import { describe, expect, it } from 'vitest';
import { createHandler } from '../../extension/lib/handler.js';
import { LIMITS } from '../../extension/lib/protocol.js';
import { LINKS_MARK } from '../../extension/lib/text.js';
import { makeChrome, PANEL_SENDER, type FakeChrome } from './fakeChrome';

const RESULTS = 'Développeur Android freelance Paris 600 euros par jour télétravail complet mission de six mois. '.repeat(20);

function setup(opts: Parameters<typeof makeChrome>[0] = {}) {
  const fake = makeChrome(opts);
  let t = 1_000_000;
  const h = createHandler({
    chrome: fake.chrome,
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
  });
  return {
    fake,
    advance: (ms: number) => (t += ms),
    send: (msg: unknown, over: { sender?: unknown; gesture?: boolean } = {}): Promise<any> => h.handle(msg, 'sender' in over ? over.sender : PANEL_SENDER, over.gesture ?? true),
  };
}

async function openTwo(s: ReturnType<typeof setup>) {
  const r = await s.send({
    type: 'open',
    tabs: [
      { sourceId: 'malt', url: 'https://www.malt.fr/s?q=android' },
      { sourceId: 'indeed', url: 'https://fr.indeed.com/jobs?q=android' },
    ],
  });
  const [a, b] = [...s.fake.tabs.values()];
  a!.text = RESULTS;
  b!.text = RESULTS;
  return r;
}

describe('who may talk to the extension', () => {
  it.each([
    ['another extension', { id: 'other', tab: { id: 1 }, frameId: 0, url: 'http://localhost/' }],
    ['no tab (extension page)', { id: 'ext-id', url: 'http://localhost/' }],
    ['a sub-frame', { id: 'ext-id', tab: { id: 1 }, frameId: 3, url: 'http://localhost/' }],
    ['a third-party page', { id: 'ext-id', tab: { id: 1 }, frameId: 0, url: 'https://evil.example/' }],
    ['no sender', undefined],
    ['another local app (other port)', { id: 'ext-id', tab: { id: 1 }, frameId: 0, url: 'http://localhost:3000/', origin: 'http://localhost:3000' }],
    ['an origin that disagrees with the address', { id: 'ext-id', tab: { id: 1 }, frameId: 0, url: 'http://localhost:5173/', origin: 'http://localhost:3000' }],
  ])('refuses %s', async (_n, sender) => {
    const s = setup();
    expect(await s.send({ type: 'ping' }, { sender })).toEqual({ ok: false, error: 'forbidden_origin' });
    expect(s.fake.calls).toEqual([]);
  });

  it('refuses a malformed message', async () => {
    const s = setup();
    expect(await s.send({ type: 'open', tabs: 'x' })).toEqual({ ok: false, error: 'bad_request' });
    expect(await s.send('ping')).toEqual({ ok: false, error: 'bad_request' });
  });

  it('answers a ping with the permission state', async () => {
    expect(await setup().send({ type: 'ping' })).toEqual({ ok: true, type: 'pong', version: 1, granted: true });
    expect((await setup({ granted: 'none' }).send({ type: 'ping' })).granted).toBe(false);
  });
});

describe('open', () => {
  it('opens each address in a background tab', async () => {
    const s = setup();
    const r = await openTwo(s);
    expect(r).toEqual({ ok: true, type: 'opened', tabs: [{ sourceId: 'malt', status: 'opened' }, { sourceId: 'indeed', status: 'opened' }] });
    expect(s.fake.calls.filter((c) => c.startsWith('tabs.create'))).toEqual([
      'tabs.create https://www.malt.fr/s?q=android active=false',
      'tabs.create https://fr.indeed.com/jobs?q=android active=false',
    ]);
  });

  it('needs a user gesture', async () => {
    const s = setup();
    const r = await s.send({ type: 'open', tabs: [{ sourceId: 'malt', url: 'https://www.malt.fr/' }] }, { gesture: false });
    expect(r).toEqual({ ok: false, error: 'needs_user_gesture' });
    expect(s.fake.tabs.size).toBe(0);
  });

  it('refuses addresses outside the extension table (host, path, https); opens the good ones', async () => {
    const s = setup();
    const r = await s.send({
      type: 'open',
      tabs: [
        { sourceId: 'a', url: 'https://evil.example/' },
        { sourceId: 'b', url: 'http://www.malt.fr/' },
        { sourceId: 'c', url: 'https://www.upwork.com/ab/messages/' }, // allowed site, account path
        { sourceId: 'd', url: 'https://www.malt.fr/s?q=ok' },
        { sourceId: 'd', url: 'https://www.malt.fr/dup' },
      ],
    });
    expect(r.tabs).toEqual([
      { sourceId: 'a', status: 'refused', reason: 'host_not_allowed' },
      { sourceId: 'b', status: 'refused', reason: 'not_https' },
      { sourceId: 'c', status: 'refused', reason: 'path_not_allowed' },
      { sourceId: 'd', status: 'opened' },
      { sourceId: 'd', status: 'refused', reason: 'duplicate' },
    ]);
    expect(s.fake.tabs.size).toBe(1);
  });

  it('reports a failed tab creation as failed, not as opened', async () => {
    const s = setup();
    s.fake.chrome.tabs.create = async () => {
      throw new Error('boom');
    };
    const r = await s.send({ type: 'open', tabs: [{ sourceId: 'malt', url: 'https://www.malt.fr/' }] });
    expect(r.tabs).toEqual([{ sourceId: 'malt', status: 'failed', reason: 'tab_create' }]);
  });
});

describe('read', () => {
  it('needs the click on the panel first (arm), and the arm expires', async () => {
    const s = setup();
    await openTwo(s);
    expect(await s.send({ type: 'read', sourceId: 'malt' })).toEqual({ ok: false, error: 'not_armed' });
    expect(await s.send({ type: 'arm' }, { gesture: false })).toEqual({ ok: false, error: 'needs_user_gesture' });
    expect((await s.send({ type: 'arm' })).type).toBe('armed');
    expect((await s.send({ type: 'read', sourceId: 'malt' })).status).toBe('read');
    s.advance(LIMITS.armTtlMs + 1);
    expect(await s.send({ type: 'read', sourceId: 'indeed' })).toEqual({ ok: false, error: 'not_armed' });
  });

  it('reads the visible text of a tab it opened, capped, and nothing else is touched', async () => {
    const s = setup();
    await openTwo(s);
    s.fake.tabs.get(100)!.text = 'x '.repeat(LIMITS.maxTextChars);
    await s.send({ type: 'arm' });
    const r = await s.send({ type: 'read', sourceId: 'malt' });
    expect(r.status).toBe('read');
    expect(r.text.length).toBe(LIMITS.maxTextChars);
    expect(r.truncated).toBe(true);
    expect(s.fake.executed).toEqual([100]);
    // No navigation, no tab update, no cookies, nothing but create / get / executeScript / storage.
    expect(s.fake.calls.filter((c) => !/^(tabs\.create|tabs\.get|scripting\.executeScript|storage\.)/.test(c))).toEqual([]);
  });

  it('never reads a tab it did not open', async () => {
    const s = setup();
    await openTwo(s);
    s.fake.tabs.set(7, { id: 7, url: 'https://www.malt.fr/private', status: 'complete', text: 'secret' });
    await s.send({ type: 'arm' });
    expect((await s.send({ type: 'read', sourceId: 'unknown' })).status).toBe('not_tracked');
    expect(s.fake.executed).toEqual([]);
  });

  it('forgets the tabs of a previous opening', async () => {
    const s = setup();
    await openTwo(s);
    await s.send({ type: 'open', tabs: [{ sourceId: 'linkedin', url: 'https://www.linkedin.com/jobs/search/?keywords=a' }] });
    await s.send({ type: 'arm' });
    expect((await s.send({ type: 'read', sourceId: 'malt' })).status).toBe('not_tracked');
  });

  it('forget clears the tracking and the arm', async () => {
    const s = setup();
    await openTwo(s);
    await s.send({ type: 'arm' });
    expect((await s.send({ type: 'forget' })).type).toBe('forgotten');
    expect(await s.send({ type: 'read', sourceId: 'malt' })).toEqual({ ok: false, error: 'not_armed' });
  });

  it('says no_permission when the user has not granted the site', async () => {
    const s = setup({ granted: 'none' });
    await openTwo(s);
    await s.send({ type: 'arm' });
    const r = await s.send({ type: 'read', sourceId: 'malt' });
    expect(r.status).toBe('no_permission');
    expect(s.fake.executed).toEqual([]);
  });

  it('reports navigated_away and reads nothing when the tab left the allowed host or path', async () => {
    const s = setup();
    await openTwo(s);
    s.fake.tabs.get(100)!.url = 'https://accounts.google.com/signin';
    s.fake.tabs.get(101)!.url = 'http://fr.indeed.com/jobs/downgraded';
    await s.send({ type: 'arm' });
    expect((await s.send({ type: 'read', sourceId: 'malt' })).status).toBe('navigated_away');
    expect((await s.send({ type: 'read', sourceId: 'indeed' })).status).toBe('navigated_away');
    expect(s.fake.executed).toEqual([]);
  });

  it.each([
    'https://www.malt.fr/login',
    'https://www.malt.fr/dashboard/messages',
    'https://login.malt.fr/s',
    'https://www.linkedin.com/jobs/search/?keywords=a', // another site than the one opened
  ])('the tab moved to %s: not read, text withheld', async (url) => {
    const s = setup();
    await openTwo(s);
    s.fake.tabs.get(100)!.url = url;
    await s.send({ type: 'arm' });
    const r = await s.send({ type: 'read', sourceId: 'malt' });
    expect(r.status).toBe('navigated_away');
    expect(r.text).toBeUndefined();
    expect(s.fake.executed).toEqual([]);
  });

  it('re-checks the address on every read: a tab that comes back to a results page is read again', async () => {
    const s = setup();
    await openTwo(s);
    await s.send({ type: 'arm' });
    s.fake.tabs.get(100)!.url = 'https://www.malt.fr/account';
    expect((await s.send({ type: 'read', sourceId: 'malt' })).status).toBe('navigated_away');
    s.fake.tabs.get(100)!.url = 'https://www.malt.fr/s?q=android';
    expect((await s.send({ type: 'read', sourceId: 'malt' })).status).toBe('read');
  });

  it('a login wall found by the text on an allowed results address is still reported, text withheld', async () => {
    const s = setup();
    await openTwo(s);
    s.fake.tabs.get(100)!.text = 'Connectez-vous pour voir les résultats.';
    await s.send({ type: 'arm' });
    const r = await s.send({ type: 'read', sourceId: 'malt' });
    expect(r.status).toBe('login_wall');
    expect(r.text).toBeUndefined();
  });

  it('empty page: status empty, no text', async () => {
    const s = setup();
    await openTwo(s);
    s.fake.tabs.get(100)!.text = '';
    await s.send({ type: 'arm' });
    const r = await s.send({ type: 'read', sourceId: 'malt' });
    expect(r).toMatchObject({ status: 'empty', chars: 0 });
    expect(r.text).toBeUndefined();
  });

  it('closed tab', async () => {
    const s = setup();
    await openTwo(s);
    s.fake.tabs.delete(100);
    await s.send({ type: 'arm' });
    expect((await s.send({ type: 'read', sourceId: 'malt' })).status).toBe('closed');
  });

  it('waits for loading, then gives up honestly as loading', async () => {
    const s = setup();
    await openTwo(s);
    s.fake.tabs.get(100)!.status = 'loading';
    await s.send({ type: 'arm' });
    expect((await s.send({ type: 'read', sourceId: 'malt' })).status).toBe('loading');
    expect(s.fake.executed).toEqual([]);
  });

  it('reads a tab that finishes loading during the wait', async () => {
    const s = setup();
    await openTwo(s);
    const tab = s.fake.tabs.get(100)!;
    tab.status = 'loading';
    let polls = 0;
    const get = s.fake.chrome.tabs.get;
    s.fake.chrome.tabs.get = async (id: number) => {
      if (++polls === 3) tab.status = 'complete';
      return get(id);
    };
    await s.send({ type: 'arm' });
    expect((await s.send({ type: 'read', sourceId: 'malt' })).status).toBe('read');
  });

  it('appends the links of the page itself, and only those', async () => {
    const s = setup();
    await openTwo(s);
    s.fake.tabs.get(100)!.links = [
      { href: 'https://www.malt.fr/project/123', label: 'Développeur   Android freelance' },
      { href: 'https://evil.example/offer', label: 'Développeur Android ailleurs' },
      { href: 'http://www.malt.fr/project/124', label: 'Sans chiffrement du tout' },
      { href: 'https://www.malt.fr/project/125', label: 'Court' },
      { href: 'https://www.malt.fr/project/123', label: 'Doublon de la première' },
    ];
    await s.send({ type: 'arm' });
    const r = await s.send({ type: 'read', sourceId: 'malt' });
    expect(r.status).toBe('read');
    const trailer = r.text.slice(r.text.indexOf(LINKS_MARK));
    expect(trailer).toBe(`${LINKS_MARK}\nhttps://www.malt.fr/project/123\tDéveloppeur Android freelance\n`);
    expect(r.chars).toBe(RESULTS.trim().length);
  });

  it('keeps text and links inside the size limit', async () => {
    const s = setup();
    await openTwo(s);
    const tab = s.fake.tabs.get(100)!;
    tab.text = 'x '.repeat(LIMITS.maxTextChars);
    tab.links = [{ href: 'https://www.malt.fr/project/123', label: 'Développeur Android freelance' }];
    await s.send({ type: 'arm' });
    const r = await s.send({ type: 'read', sourceId: 'malt' });
    expect(r.text.length).toBe(LIMITS.maxTextChars);
    expect(r.text.endsWith('\tDéveloppeur Android freelance\n')).toBe(true);
  });

  it('a wall page is still a wall, whatever its links', async () => {
    const s = setup();
    await openTwo(s);
    const tab = s.fake.tabs.get(100)!;
    tab.text = 'Connectez-vous pour voir les résultats.';
    tab.links = [{ href: 'https://www.malt.fr/project/123', label: 'Développeur Android freelance' }];
    await s.send({ type: 'arm' });
    const r = await s.send({ type: 'read', sourceId: 'malt' });
    expect(r.status).toBe('login_wall');
    expect(r.text).toBeUndefined();
  });

  it('a script failure is failed, not empty', async () => {
    const s = setup();
    await openTwo(s);
    s.fake.chrome.scripting.executeScript = async () => {
      throw new Error('Cannot access contents of the page');
    };
    await s.send({ type: 'arm' });
    expect((await s.send({ type: 'read', sourceId: 'malt' })).status).toBe('failed');
  });
});
