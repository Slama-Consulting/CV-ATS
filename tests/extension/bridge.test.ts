import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The bridge is a classic content script: run its source against fake window, chrome, navigator.
const SOURCE = readFileSync('extension/content-bridge.js', 'utf8');

function boot(opts: { active?: boolean; hasActivation?: boolean; reply?: unknown; lastError?: boolean; throws?: boolean } = {}) {
  const listeners: Array<(e: unknown) => void> = [];
  const posted: Array<{ msg: any; origin: string }> = [];
  const sent: any[] = [];
  const win: any = {
    location: { origin: 'http://localhost:5173' },
    addEventListener: (_t: string, fn: (e: unknown) => void) => listeners.push(fn),
    postMessage: (msg: unknown, origin: string) => posted.push({ msg, origin }),
  };
  const chrome: any = {
    runtime: {
      lastError: opts.lastError ? { message: 'x' } : undefined,
      sendMessage: (m: unknown, cb: (r: unknown) => void) => {
        if (opts.throws) throw new Error('context invalidated');
        sent.push(m);
        cb(opts.reply === undefined && !opts.lastError ? { ok: true, type: 'pong' } : opts.reply);
      },
    },
  };
  const navigator = opts.hasActivation === false ? {} : { userActivation: { isActive: opts.active ?? true } };
  new Function('window', 'chrome', 'navigator', SOURCE)(win, chrome, navigator);
  const fire = (e: object) => listeners.forEach((l) => l(e));
  return { win, fire, posted, sent };
}

const good = (over: object = {}) => ({ source: undefined as unknown, origin: 'http://localhost:5173', data: { channel: 'cvpanel-extension', dir: 'req', id: 'r1', payload: { type: 'ping' } }, ...over });

describe('content bridge', () => {
  it('forwards a panel request and answers on the same origin', () => {
    const b = boot();
    b.fire(good({ source: b.win }));
    expect(b.sent).toEqual([{ payload: { type: 'ping' }, userActivated: true }]);
    expect(b.posted).toEqual([{ msg: { channel: 'cvpanel-extension', dir: 'res', id: 'r1', response: { ok: true, type: 'pong' } }, origin: 'http://localhost:5173' }]);
  });

  it.each([
    ['another window (frame)', (b: any) => ({ source: {} , origin: b.win.location.origin })],
    ['another origin', (b: any) => ({ source: b.win, origin: 'https://evil.example' })],
    ['a wrong channel', (b: any) => ({ source: b.win, data: { channel: 'x', dir: 'req', id: 'r', payload: {} } })],
    ['a response, not a request', (b: any) => ({ source: b.win, data: { channel: 'cvpanel-extension', dir: 'res', id: 'r', payload: {} } })],
    ['no id', (b: any) => ({ source: b.win, data: { channel: 'cvpanel-extension', dir: 'req', payload: {} } })],
    ['a huge id', (b: any) => ({ source: b.win, data: { channel: 'cvpanel-extension', dir: 'req', id: 'x'.repeat(65), payload: {} } })],
    ['a non-object', (b: any) => ({ source: b.win, data: 'hello' })],
  ])('ignores %s', (_n, make) => {
    const b = boot();
    b.fire({ ...good(), ...make(b) });
    expect(b.sent).toEqual([]);
    expect(b.posted).toEqual([]);
  });

  it('reports no user activation (or none supported) as false', () => {
    const a = boot({ active: false });
    a.fire(good({ source: a.win }));
    expect(a.sent[0].userActivated).toBe(false);
    const b = boot({ hasActivation: false });
    b.fire(good({ source: b.win }));
    expect(b.sent[0].userActivated).toBe(false);
  });

  it('answers unavailable when the extension cannot be reached', () => {
    for (const o of [{ lastError: true }, { throws: true }, { reply: undefined, lastError: false, hasActivation: true }] as const) {
      const b = boot(o as never);
      b.fire(good({ source: b.win }));
      expect(b.posted.length).toBeGreaterThan(0);
    }
    const b = boot({ lastError: true });
    b.fire(good({ source: b.win }));
    expect(b.posted[0]!.msg.response).toEqual({ ok: false, error: 'unavailable' });
  });
});
