import { describe, expect, it, vi } from 'vitest';
import type { ExtensionClient } from '../../src/search/extensionClient';
import { ExtensionClientError, type ExtTabRead } from '../../src/search/extensionProtocol';
import { ExtensionSession, type ExtSource } from '../../src/search/extensionSession';

const SOURCES: ExtSource[] = [
  { id: 'malt', label: 'Malt', href: 'https://www.malt.fr/', home: true },
  { id: 'indeed', label: 'Indeed', href: 'https://fr.indeed.com/jobs?q=a', home: false },
  { id: 'apec', label: 'APEC', href: 'https://www.apec.fr/x', home: false },
];

function fakeClient(over: Partial<ExtensionClient> & { reads?: Record<string, ExtTabRead | Error> } = {}) {
  const order: string[] = [];
  const client: ExtensionClient = {
    ping: vi.fn(async () => ({ version: 1, granted: true })),
    open: vi.fn(async (tabs: Array<{ sourceId: string }>) => tabs.map((t) => ({ sourceId: t.sourceId, status: 'opened' as const }))),
    arm: vi.fn(async () => {}),
    readTab: vi.fn(async (id: string) => {
      order.push(id);
      const r = over.reads?.[id] ?? { sourceId: id, status: 'read' as const, text: `texte ${id}`, chars: 9 };
      if (r instanceof Error) throw r;
      return r;
    }),
    forget: vi.fn(async () => {}),
    ...over,
  };
  return { client, order };
}

function make(over: Parameters<typeof fakeClient>[0] = {}, seconds = 3) {
  const { client, order } = fakeClient(over);
  const ticks: number[] = [];
  const phases: string[] = [];
  const session = new ExtensionSession({
    client,
    sources: SOURCES,
    countdownSeconds: seconds,
    sleep: async () => {},
    onChange: (s) => {
      phases.push(s.phase);
      if (s.phase === 'countdown') ticks.push(s.countdown);
    },
  });
  return { session, client, order, ticks, phases };
}

const states = (s: ExtensionSession) => Object.fromEntries(s.snapshot().tabs.map((t) => [t.id, t.state]));

describe('open all', () => {
  it('opens each source once and marks the tabs', async () => {
    const m = make();
    await m.session.openAll();
    expect(m.client.open).toHaveBeenCalledWith(
      [
        { sourceId: 'malt', url: 'https://www.malt.fr/' },
        { sourceId: 'indeed', url: 'https://fr.indeed.com/jobs?q=a' },
        { sourceId: 'apec', url: 'https://www.apec.fr/x' },
      ],
      expect.anything(),
    );
    expect(m.session.snapshot().phase).toBe('opened');
    expect(states(m.session)).toEqual({ malt: 'opened', indeed: 'opened', apec: 'opened' });
  });

  it('shows refused and failed tabs as such (never as opened)', async () => {
    const m = make({
      open: vi.fn(async () => [
        { sourceId: 'malt', status: 'refused' as const, reason: 'path_not_allowed' },
        { sourceId: 'indeed', status: 'failed' as const },
        { sourceId: 'apec', status: 'opened' as const },
      ]),
    });
    await m.session.openAll();
    expect(states(m.session)).toEqual({ malt: 'refused', indeed: 'failed', apec: 'opened' });
    expect(m.session.snapshot().tabs[0]!.reason).toBe('path_not_allowed');
  });

  it('an unreachable extension is a session error, nothing opened', async () => {
    const m = make({ open: vi.fn(async () => Promise.reject(new ExtensionClientError('timeout'))) });
    await m.session.openAll();
    expect(m.session.snapshot()).toMatchObject({ phase: 'idle', error: 'unavailable' });
  });

  it('a missing click is reported as a gesture error', async () => {
    const m = make({ open: vi.fn(async () => Promise.reject(new ExtensionClientError('refused', 'needs_user_gesture'))) });
    await m.session.openAll();
    expect(m.session.snapshot().error).toBe('gesture');
  });
});

describe('read the open tabs', () => {
  it('arms with the click, counts down visibly, then reads one tab after another', async () => {
    const m = make();
    await m.session.openAll();
    await m.session.readAll();
    expect(m.client.arm).toHaveBeenCalledTimes(1);
    expect(m.ticks).toEqual([3, 2, 1]);
    expect(m.order).toEqual(['malt', 'indeed', 'apec']);
    expect(m.session.snapshot().phase).toBe('done');
    expect(states(m.session)).toEqual({ malt: 'read', indeed: 'read', apec: 'read' });
  });

  it('hands texts to waiters, and to later askers', async () => {
    const m = make();
    const ac = new AbortController();
    await m.session.openAll();
    const early = m.session.waitForText('indeed', ac.signal);
    await m.session.readAll();
    expect(await early).toBe('texte indeed');
    expect(await m.session.waitForText('apec', ac.signal)).toBe('texte apec');
  });

  it('reports every non-read outcome honestly and passes no text for them', async () => {
    const m = make({
      reads: {
        malt: { sourceId: 'malt', status: 'login_wall', chars: 40 },
        indeed: { sourceId: 'indeed', status: 'empty', chars: 0 },
        apec: new ExtensionClientError('timeout'),
      },
    });
    const ac = new AbortController();
    const got = vi.fn();
    await m.session.openAll();
    void m.session.waitForText('malt', ac.signal).then(got);
    await m.session.readAll();
    expect(states(m.session)).toEqual({ malt: 'login_wall', indeed: 'empty', apec: 'failed' });
    expect(got).not.toHaveBeenCalled();
  });

  it('reading again only re-reads the tabs that gave nothing (after a login, say)', async () => {
    const reads: Record<string, ExtTabRead> = { malt: { sourceId: 'malt', status: 'login_wall' } };
    const m = make({ reads });
    await m.session.openAll();
    await m.session.readAll();
    expect(m.order).toEqual(['malt', 'indeed', 'apec']);
    delete reads.malt;
    await m.session.readAll();
    expect(m.order).toEqual(['malt', 'indeed', 'apec', 'malt']);
    expect(states(m.session).malt).toBe('read');
    expect(m.client.arm).toHaveBeenCalledTimes(2);
  });

  it('does nothing before the tabs are opened', async () => {
    const m = make();
    await m.session.readAll();
    expect(m.client.arm).not.toHaveBeenCalled();
  });

  it('a source handled by hand during the countdown is not read', async () => {
    const m = make();
    await m.session.openAll();
    const p = m.session.readAll();
    m.session.release('indeed');
    await p;
    expect(m.order).toEqual(['malt', 'apec']);
    expect(states(m.session).indeed).toBe('released');
  });
});

describe('cancel', () => {
  it('stops the countdown before any tab is read, and tells the extension to forget', async () => {
    const { client } = fakeClient();
    let session!: ExtensionSession;
    session = new ExtensionSession({
      client,
      sources: SOURCES,
      countdownSeconds: 10,
      sleep: async () => session.cancel(),
    });
    await session.openAll();
    await session.readAll();
    expect(client.readTab).not.toHaveBeenCalled();
    expect(session.snapshot().phase).toBe('cancelled');
    expect(client.forget).toHaveBeenCalled();
  });

  it('stops between two tabs: what was read is kept, the rest is not read', async () => {
    const { client, order } = fakeClient();
    let session!: ExtensionSession;
    const read = client.readTab;
    client.readTab = vi.fn(async (id: string, s?: AbortSignal) => {
      const r = await read(id, s);
      if (id === 'malt') session.cancel();
      return r;
    });
    session = new ExtensionSession({ client, sources: SOURCES, countdownSeconds: 1, sleep: async () => {} });
    await session.openAll();
    await session.readAll();
    expect(order).toEqual(['malt']);
    expect(session.snapshot().phase).toBe('cancelled');
  });

  it('a waiter is never resolved after cancel', async () => {
    const m = make();
    const got = vi.fn();
    await m.session.openAll();
    void m.session.waitForText('malt', new AbortController().signal).then(got);
    m.session.cancel();
    await m.session.readAll();
    await Promise.resolve();
    expect(got).not.toHaveBeenCalled();
  });
});
