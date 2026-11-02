// Message protocol between the panel (page), the bridge (content script) and the
// background worker. The panel is NOT trusted: every field is checked here.
// Keep in sync with src/search/extensionProtocol.ts (the panel's side of the same protocol).

export const CHANNEL = 'cvpanel-extension';
export const PROTOCOL_VERSION = 1;

export const LIMITS = Object.freeze({
  maxTabs: 15,
  maxUrlChars: 2000,
  maxIdChars: 60,
  maxHosts: 60,
  maxHostChars: 100,
  /** Same value as MAX_PASTE_CHARS in src/search/parsePaste.ts. */
  maxTextChars: 60000,
  /** "Read" is accepted this long after the user's click on the panel ("arm"). */
  armTtlMs: 5 * 60 * 1000,
  /** Longest wait for a tab to finish loading before it is reported as still loading. */
  loadWaitMs: 8000,
  loadPollMs: 500,
});

function isRecord(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v, max) {
  return typeof v === 'string' && v.length > 0 && v.length <= max;
}

/**
 * Checks the shape of a request. Returns {ok:true, request} with a clean copy
 * (unknown keys dropped), or {ok:false}.
 * @param {unknown} raw
 */
export function validateRequest(raw) {
  if (!isRecord(raw)) return { ok: false };
  switch (raw.type) {
    case 'ping':
    case 'arm':
    case 'forget':
      return { ok: true, request: { type: raw.type } };
    case 'read':
      if (!str(raw.sourceId, LIMITS.maxIdChars)) return { ok: false };
      return { ok: true, request: { type: 'read', sourceId: raw.sourceId } };
    case 'open': {
      if (!Array.isArray(raw.tabs) || raw.tabs.length === 0 || raw.tabs.length > LIMITS.maxTabs) return { ok: false };
      if (!Array.isArray(raw.catalogueHosts) || raw.catalogueHosts.length > LIMITS.maxHosts) return { ok: false };
      const tabs = [];
      for (const t of raw.tabs) {
        if (!isRecord(t) || !str(t.sourceId, LIMITS.maxIdChars) || !str(t.url, LIMITS.maxUrlChars)) return { ok: false };
        tabs.push({ sourceId: t.sourceId, url: t.url });
      }
      const catalogueHosts = [];
      for (const h of raw.catalogueHosts) {
        if (!str(h, LIMITS.maxHostChars)) return { ok: false };
        catalogueHosts.push(h);
      }
      return { ok: true, request: { type: 'open', tabs, catalogueHosts } };
    }
    default:
      return { ok: false };
  }
}
