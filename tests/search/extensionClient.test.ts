import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createHandler } from '../../extension/lib/handler.js';
import { createExtensionClient } from '../../src/search/extensionClient';
import { ExtensionClientError } from '../../src/search/extensionProtocol';
import { MAX_PASTE_CHARS } from '../../src/search/parsePaste';
import { makeChrome, PANEL_SENDER } from '../extension/fakeChrome';

const ORIGIN = 'http://localhost:5173';

/** A window-like bus: postMessage delivers to every listener, asynchronously, like the browser. */
function fakeWindow() {
  const listeners = new Set<(e: unknown) => void>();
  const win: any = {
    location: { origin: ORIGIN },
    addEventListener: (_t: string, fn: (e: unknown) => void) => listeners.add(fn),
    removeEventListener: (_t: string, fn: (e: unknown) => void) => listeners.delete(fn),
    postMessage: (data: unknown, origin: string) => {
      if (origin !== ORIGIN) return;
      queueMicrotask(() => [...listeners].forEach((l) => l({ source: win, origin: ORIGIN, data })));
    },
    listeners,
  };
  return win as Window & { listeners: Set<unknown> };
}

/** The bridge ("content script") answering on that window with a canned response. */
function answerWith(win: any, respond: (payload: any) => unknown) {
  win.addEventListener('message', (e: any) => {
    const d = e.data;
    if (d?.dir !== 'req') return;
    win.postMessage({ channel: 'cvpanel-extension', dir: 'res', id: d.id, response: respond(d.payload) }, ORIGIN);
  });
}

describe('without an extension', () => {
  it('ping times out quietly: undefined, listener removed', async () => {
    const win = fakeWindow();
    const c = createExtensionClient({ win, pingTimeoutMs: 20 });
    expect(await c.ping()).toBeUndefined();
    expect(win.listeners.size).toBe(0);
  });
  it('ping answers undefined when the answer is not a pong', async () => {
    for (const bad of [null, 'x', { ok: true, type: 'pong' }, { ok: true, type: 'opened' }, { ok: false, error: 'x' }, { ok: true, type: 'pong', version: 1, granted: 'yes' }]) {
      const win = fakeWindow();
      answerWith(win, () => bad);
      expect(await createExtensionClient({ win, pingTimeoutMs: 50 }).ping()).toBeUndefined();
    }
  });
  it('open rejects with a typed timeout', async () => {
    const c = createExtensionClient({ win: fakeWindow(), requestTimeoutMs: 20 });
    await expect(c.open([{ sourceId: 'a', url: 'https://x.y/' }])).rejects.toMatchObject({ kind: 'timeout' });
  });
  it('an aborted signal rejects at once and detaches', async () => {
    const win = fakeWindow();
    const ac = new AbortController();
    const c = createExtensionClient({ win, requestTimeoutMs: 1000 });
    const p = c.readTab('a', ac.signal);
    ac.abort();
    await expect(p).rejects.toMatchObject({ kind: 'aborted' });
    expect(win.listeners.size).toBe(0);
    await expect(c.readTab('a', ac.signal)).rejects.toBeInstanceOf(ExtensionClientError);
  });
});

describe('answers are untrusted', () => {
  it('ignores answers from another origin or window, and with another id', async () => {
    const win = fakeWindow() as any;
    const c = createExtensionClient({ win, pingTimeoutMs: 30 });
    const p = c.ping();
    await Promise.resolve();
    const ev = (over: object) => [...win.listeners].forEach((l: any) => l({ source: win, origin: ORIGIN, data: { channel: 'cvpanel-extension', dir: 'res', id: 'wrong', response: { ok: true, type: 'pong', version: 1, granted: true } }, ...over }));
    ev({});
    ev({ origin: 'https://evil.example' });
    ev({ source: {} });
    expect(await p).toBeUndefined();
  });

  it('maps an error code to ExtensionClientError(refused)', async () => {
    const win = fakeWindow();
    answerWith(win, () => ({ ok: false, error: 'needs_user_gesture' }));
    await expect(createExtensionClient({ win }).arm()).rejects.toMatchObject({ kind: 'refused', code: 'needs_user_gesture' });
  });

  it('rejects malformed open and read answers', async () => {
    const win = fakeWindow();
    answerWith(win, (p) => {
      if (p.type === 'open') return { ok: true, type: 'opened', tabs: [{ sourceId: 'a', status: 'exploded' }] };
      if (p.type === 'read' && p.sourceId === 'wrongid') return { ok: true, type: 'tab', sourceId: 'other', status: 'read', text: 'x' };
      if (p.type === 'read' && p.sourceId === 'notext') return { ok: true, type: 'tab', sourceId: 'notext', status: 'read' };
      return { ok: true, type: 'tab', sourceId: p.sourceId, status: 'banana' };
    });
    const c = createExtensionClient({ win });
    await expect(c.open([{ sourceId: 'a', url: 'https://x.y/' }])).rejects.toMatchObject({ kind: 'bad_response' });
    await expect(c.readTab('wrongid')).rejects.toMatchObject({ kind: 'bad_response' });
    await expect(c.readTab('notext')).rejects.toMatchObject({ kind: 'bad_response' });
    await expect(c.readTab('b')).rejects.toMatchObject({ kind: 'bad_response' });
  });

  it('caps the text it hands to the paste pipeline and never takes text from a non-read status', async () => {
    const win = fakeWindow();
    answerWith(win, (p) =>
      p.sourceId === 'big'
        ? { ok: true, type: 'tab', sourceId: 'big', status: 'read', text: 'x'.repeat(MAX_PASTE_CHARS + 500), chars: 9, truncated: false }
        : { ok: true, type: 'tab', sourceId: p.sourceId, status: 'login_wall', text: 'smuggled', chars: 3 },
    );
    const c = createExtensionClient({ win });
    expect((await c.readTab('big')).text!.length).toBe(MAX_PASTE_CHARS);
    const wall = await c.readTab('w');
    expect(wall.status).toBe('login_wall');
    expect(wall.text).toBeUndefined();
  });
});

describe('end to end with the real bridge and the real handler (fake chrome)', () => {
  it('ping, open, arm, read, forget', async () => {
    const win = fakeWindow() as any;
    const fake = makeChrome();
    const handler = createHandler({ chrome: fake.chrome, sleep: async () => {} });
    const src = readFileSync('extension/content-bridge.js', 'utf8');
    const chromeForBridge = {
      runtime: {
        lastError: undefined,
        sendMessage: (m: any, cb: (r: unknown) => void) => void handler.handle(m.payload, PANEL_SENDER, m.userActivated).then(cb),
      },
    };
    new Function('window', 'chrome', 'navigator', src)(win, chromeForBridge, { userActivation: { isActive: true } });

    const c = createExtensionClient({ win });
    expect(await c.ping()).toEqual({ version: 1, granted: true });
    const opened = await c.open(
      [
        { sourceId: 'malt', url: 'https://www.malt.fr/s?q=a' },
        { sourceId: 'evil', url: 'https://evil.example/' },
        { sourceId: 'acct', url: 'https://www.malt.fr/dashboard' },
      ],
    );
    expect(opened).toEqual([
      { sourceId: 'malt', status: 'opened' },
      { sourceId: 'evil', status: 'refused', reason: 'host_not_allowed' },
      { sourceId: 'acct', status: 'refused', reason: 'path_not_allowed' },
    ]);
    fake.tabs.get(100)!.text = 'Mission Android freelance à Paris, 600 euros par jour, télétravail complet, six mois. '.repeat(5);
    await c.arm();
    const r = await c.readTab('malt');
    expect(r.status).toBe('read');
    expect(r.text).toContain('Mission Android');
    await c.forget();
    await expect(c.readTab('malt')).rejects.toMatchObject({ kind: 'refused', code: 'not_armed' });
  });
});
