// The extension's whole behaviour, with the browser API passed in (a fake in tests).
//
// Boundary (agreed with the owner, do not widen):
//  - it opens the tab addresses the panel sends, nothing else;
//  - after the user's click on the panel ("arm"), it reads document.body.innerText of the
//    tabs IT opened, plus the addresses and labels of that page's own links, nothing else;
//  - it makes no request of its own, never navigates, clicks, scrolls, fills a form,
//    logs in, or touches cookies or credentials.

import { allPermissionPatterns, checkPageUrl, matchesPanelOrigin, permissionPattern } from './hosts.js';
import { LIMITS, PROTOCOL_VERSION, validateRequest } from './protocol.js';
import { capText, classifyPage, linksBlock, readPageText } from './text.js';

const STATE_KEY = 'cvpanel.session';

/**
 * @param {{chrome: any, now?: () => number, sleep?: (ms: number) => Promise<void>}} deps
 */
export function createHandler({ chrome, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  async function loadState() {
    const got = await chrome.storage.session.get(STATE_KEY);
    const s = got && got[STATE_KEY];
    return s && typeof s === 'object' && s.tabs && typeof s.tabs === 'object' ? s : { tabs: {}, armedAt: 0 };
  }

  async function saveState(state) {
    await chrome.storage.session.set({ [STATE_KEY]: state });
  }

  function panelPatterns() {
    const scripts = chrome.runtime.getManifest().content_scripts ?? [];
    return scripts.flatMap((s) => s.matches ?? []);
  }

  /**
   * The message must come from OUR bridge, in the top frame of a panel page. The origin is
   * checked exactly (scheme, host AND port), twice: the one Chrome reports (sender.origin) and
   * the one of the page address. The allowed origins are the manifest's content-script matches.
   */
  function senderOk(sender) {
    if (!sender || sender.id !== chrome.runtime.id) return false;
    if (!sender.tab || (sender.frameId !== undefined && sender.frameId !== 0)) return false;
    if (typeof sender.url !== 'string') return false;
    let origin;
    try {
      origin = new URL(sender.url).origin;
    } catch {
      return false;
    }
    if (sender.origin !== undefined && sender.origin !== origin) return false;
    return matchesPanelOrigin(origin + '/', panelPatterns());
  }

  async function ping() {
    let granted = false;
    try {
      granted = await chrome.permissions.contains({ origins: allPermissionPatterns() });
    } catch {
      granted = false;
    }
    return { ok: true, type: 'pong', version: PROTOCOL_VERSION, granted: granted === true };
  }

  async function open(request, userActivated) {
    if (!userActivated) return { ok: false, error: 'needs_user_gesture' };
    const tracked = {};
    const results = [];
    const seen = new Set();
    for (const t of request.tabs) {
      if (seen.has(t.sourceId)) {
        results.push({ sourceId: t.sourceId, status: 'refused', reason: 'duplicate' });
        continue;
      }
      seen.add(t.sourceId);
      const check = checkPageUrl(t.url);
      if (!check.ok) {
        results.push({ sourceId: t.sourceId, status: 'refused', reason: check.reason });
        continue;
      }
      try {
        // Like "open all bookmarks": a background tab, the page you are on stays in front.
        const tab = await chrome.tabs.create({ url: check.url, active: false });
        if (!tab || typeof tab.id !== 'number') throw new Error('no tab id');
        tracked[t.sourceId] = { tabId: tab.id, site: check.site };
        results.push({ sourceId: t.sourceId, status: 'opened' });
      } catch {
        results.push({ sourceId: t.sourceId, status: 'failed', reason: 'tab_create' });
      }
    }
    // A new opening replaces the previous set: only the tabs opened here can be read.
    await saveState({ tabs: tracked, armedAt: 0 });
    return { ok: true, type: 'opened', tabs: results };
  }

  async function arm(userActivated) {
    if (!userActivated) return { ok: false, error: 'needs_user_gesture' };
    const state = await loadState();
    state.armedAt = now();
    await saveState(state);
    return { ok: true, type: 'armed' };
  }

  function tabResult(sourceId, status, extra = {}) {
    return { ok: true, type: 'tab', sourceId, status, ...extra };
  }

  async function read(request) {
    const state = await loadState();
    if (!state.armedAt || now() - state.armedAt > LIMITS.armTtlMs) return { ok: false, error: 'not_armed' };
    const entry = state.tabs[request.sourceId];
    if (!entry) return tabResult(request.sourceId, 'not_tracked');

    let granted = false;
    try {
      granted = await chrome.permissions.contains({ origins: [permissionPattern(entry.site)] });
    } catch {
      granted = false;
    }
    if (!granted) return tabResult(request.sourceId, 'no_permission');

    // Wait (bounded) for the tab to finish loading, looking at where it is each time:
    // a redirect to another site stops the reading.
    let tab;
    const deadline = now() + LIMITS.loadWaitMs;
    for (;;) {
      try {
        tab = await chrome.tabs.get(entry.tabId);
      } catch {
        return tabResult(request.sourceId, 'closed');
      }
      if (!tab) return tabResult(request.sourceId, 'closed');
      // Host AND path are checked against the extension's own table every time: a tab that was
      // redirected, navigated by the user, or sent to a login page is not read.
      const where = checkPageUrl(tab.url ?? '');
      if (!where.ok || where.site !== entry.site) return tabResult(request.sourceId, 'navigated_away');
      if (tab.status === 'complete') break;
      if (now() >= deadline) return tabResult(request.sourceId, 'loading');
      await sleep(LIMITS.loadPollMs);
    }

    let injected;
    try {
      const out = await chrome.scripting.executeScript({
        target: { tabId: entry.tabId },
        func: readPageText,
        args: [LIMITS.maxTextChars],
      });
      injected = out && out[0] && out[0].result;
    } catch {
      return tabResult(request.sourceId, 'failed');
    }
    if (!injected || typeof injected.text !== 'string') return tabResult(request.sourceId, 'failed');

    // The links trailer rides after the text, inside the same size limit. The page is
    // classified on its visible text alone.
    const trailer = linksBlock(injected.links, tab.url);
    const capped = capText(injected.text, LIMITS.maxTextChars - trailer.length);
    const status = classifyPage({ url: tab.url, text: capped.text });
    const chars = capped.text.trim().length;
    // The text travels only when it is a page worth reading; a wall or an empty page is a status.
    return tabResult(request.sourceId, status, {
      chars,
      truncated: capped.truncated || injected.truncated === true,
      ...(status === 'read' ? { text: capped.text + trailer } : {}),
    });
  }

  async function forget() {
    await saveState({ tabs: {}, armedAt: 0 });
    return { ok: true, type: 'forgotten' };
  }

  /**
   * @param {unknown} raw the request
   * @param {any} sender chrome's MessageSender
   * @param {boolean} userActivated whether the panel page had a user activation when it sent it
   */
  async function handle(raw, sender, userActivated) {
    if (!senderOk(sender)) return { ok: false, error: 'forbidden_origin' };
    const v = validateRequest(raw);
    if (!v.ok) return { ok: false, error: 'bad_request' };
    try {
      switch (v.request.type) {
        case 'ping':
          return await ping();
        case 'open':
          return await open(v.request, userActivated === true);
        case 'arm':
          return await arm(userActivated === true);
        case 'read':
          return await read(v.request);
        case 'forget':
          return await forget();
        default:
          return { ok: false, error: 'bad_request' };
      }
    } catch {
      return { ok: false, error: 'internal' };
    }
  }

  return { handle };
}
