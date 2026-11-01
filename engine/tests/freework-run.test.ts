import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { EngineEvent, SearchRequest } from '../../src/search/protocol';
import { shouldBlockResource } from '../src/browser';
import { createFreeWorkRunner, FREEWORK_SOURCE_ID, MAX_LIST_PAGES, MAX_LISTINGS_PER_RUN, SOURCE_TIMEOUT_MS } from '../src/sources/freework';
import { fakeBrowser, type FakeBrowser, type FakeResponse } from './fakeBrowser';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): string => fs.readFileSync(path.join(here, 'fixtures', name), 'utf8');
const P1 = fixture('freework-list-android-p1.html');
const P2 = fixture('freework-list-android-p2.html');
const DETAIL = fixture('freework-detail-tech-lead-nantes.html');
const BLOCKED = fixture('blocked.html');
const LOGIN_WALL = fixture('login-wall.html');
const EMPTY_PAGE = '<!doctype html><html><head><title>Missions freelance IT</title></head><body><main><h1>Trouvez votre prochaine mission.</h1><p>Les missions freelance IT.</p></main></body></html>';

const ID = FREEWORK_SOURCE_ID;
const req = (over: Partial<SearchRequest> = {}): SearchRequest => ({
  titles: ['Android Developer'],
  sourceIds: [ID],
  maxPerSource: 50,
  zone: 'France',
  ...over,
});

const LIST_URL = (page?: number, q = 'Android%20Developer'): string =>
  `https://www.free-work.com/fr/tech-it/jobs?${page && page > 1 ? `page=${page}&` : ''}query=${q}&contracts=contractor`;
const isList = (u: string): boolean => u.includes('/jobs?');

/** A list page of `n` distinct cards whose titles do not match "Android". */
function genPage(pageNo: number, n: number, titleOf = (i: number) => `Poste ${pageNo}-${i}`): string {
  const cards = Array.from({ length: n }, (_, i) => {
    const slug = `p${pageNo}-c${i}`;
    return `<div class="mb-4"><div class="relative flex cursor-pointer"><div class="flex-1"><div class="p-4"><div class="flex"><div class="flex-wrap"><span class="tag bg-contractor">Freelance</span></div></div><h2><a href="/fr/tech-it/job-mission/x/${slug}">${titleOf(i)}</a></h2><time>01/11/2026</time><div class="w-full"><div class="font-bold">ESN ${i}</div><div class="line-clamp-4">Texte ${slug}</div></div></div></div></div></div>`;
  }).join('\n');
  return `<!doctype html><html><head><title>Missions</title></head><body><main>${cards}</main></body></html>`;
}

interface Run {
  events: EngineEvent[];
  fb: FakeBrowser;
}

async function run(route: (url: string, nth: number) => FakeResponse, request = req(), opts: { signal?: AbortSignal; timeoutMs?: number; detailBudgetMs?: number } = {}): Promise<Run> {
  const fb = fakeBrowser(route);
  const events: EngineEvent[] = [];
  const runner = createFreeWorkRunner({
    openBrowser: async () => fb.browser,
    sleep: fb.sleep,
    ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
    ...(opts.detailBudgetMs !== undefined ? { detailBudgetMs: opts.detailBudgetMs } : {}),
  });
  await runner(ID, request, (e) => events.push(e), opts.signal ?? new AbortController().signal);
  return { events, fb };
}

const types = (r: Run): string[] => r.events.map((e) => e.type);
const errors = (r: Run): EngineEvent[] => r.events.filter((e) => e.type === 'source_error');
const listings = (r: Run) => r.events.flatMap((e) => (e.type === 'listing' ? [e.listing] : []));
const FORBIDDEN = /\/(login|logout|fw-deals)(\/|\?|$)/;

describe('constants', () => {
  it('politeness constants are the ones decided', () => {
    expect(MAX_LISTINGS_PER_RUN).toBe(50);
    expect(MAX_LIST_PAGES).toBe(3);
    expect(SOURCE_TIMEOUT_MS).toBe(90_000);
  });
  it('the source id is the one of the catalogue (the site sends it)', () => {
    expect(ID).toBe('free-work');
  });
  it('the search template is the catalogue one, verbatim', () => {
    const catalogue = fs.readFileSync(path.join(here, '..', '..', 'src', 'search', 'sources.ts'), 'utf8');
    expect(catalogue).toContain("urlTemplate: 'https://www.free-work.com/fr/tech-it/jobs?query={mots}&contracts=contractor'");
    const mine = fs.readFileSync(path.join(here, '..', 'src', 'sources', 'freework.ts'), 'utf8');
    expect(mine).toContain('https://www.free-work.com/fr/tech-it/jobs?query={mots}&contracts=contractor');
  });
});

describe('runFreeWork: normal reading', () => {
  it('emits source_started, the listings, then source_done with the count; closes the browser', async () => {
    const r = await run((u) => (isList(u) ? { html: P1 } : { html: DETAIL }), req({ maxPerSource: 3 }));
    expect(types(r)).toEqual(['source_started', 'listing', 'listing', 'listing', 'source_done']);
    expect(r.events[0]).toEqual({ type: 'source_started', sourceId: ID });
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 3 });
    expect(listings(r).map((l) => l.title)).toEqual(['Ingénieur IOS/ Android 480 e par jour', 'Développeur android (F/H)', 'Développeur Android Senior']);
    expect(r.fb.isClosed()).toBe(true);
    expect(r.fb.opened()).toBe(1);
  });

  it('builds the search address with the catalogue template and the encoding rules', async () => {
    const r = await run(() => ({ html: P1 }), req({ titles: ['C&D $& "x"'], maxPerSource: 1 }));
    expect(r.fb.gotos()[0]).toBe('https://www.free-work.com/fr/tech-it/jobs?query=C%26D%20%24%26%20%22x%22&contracts=contractor');
  });

  it('with two titles, one page each (3 pages at most in all), de-duplicating listings', async () => {
    const r = await run((u) => ({ html: genPage(u.includes('Kotlin') ? 2 : 1, 4) }), req({ titles: ['Android', 'Kotlin'] }));
    expect(r.fb.gotos().filter(isList)).toEqual([LIST_URL(1, 'Android'), LIST_URL(1, 'Kotlin')]);
    expect(listings(r)).toHaveLength(8);
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 8 });
  });

  it('the same card seen twice is emitted once', async () => {
    const r = await run(() => ({ html: genPage(1, 4) }), req({ titles: ['Android', 'Kotlin'] }));
    expect(listings(r)).toHaveLength(4);
  });

  it('page 2 is read with ?page=2 and a page that comes back empty ends the reading', async () => {
    const r = await run((u) => (u === LIST_URL(1) ? { html: P1 } : u === LIST_URL(2) ? { html: P2 } : { html: EMPTY_PAGE }));
    expect(r.fb.gotos().filter(isList)).toEqual([LIST_URL(1), LIST_URL(2), LIST_URL(3)].slice(0, 3));
    expect(listings(r)).toHaveLength(16);
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 16 });
  });

  it('a rejected id is not run (only the Free-Work id)', async () => {
    const fb = fakeBrowser(() => ({ html: P1 }));
    const events: EngineEvent[] = [];
    const runner = createFreeWorkRunner({ openBrowser: async () => fb.browser, sleep: fb.sleep });
    await expect(runner('apec', req(), (e) => events.push(e), new AbortController().signal)).rejects.toThrow();
    expect(events).toEqual([]);
    expect(fb.gotos()).toEqual([]);
  });
});

describe('runFreeWork: caps', () => {
  it('never exceeds 50 listings, even if the request asks for 200 and the pages hold more', async () => {
    const r = await run((u) => ({ html: genPage(u.includes('page=2') ? 2 : 1, 30) }), req({ maxPerSource: 200 }));
    expect(listings(r)).toHaveLength(50);
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 50 });
    // 30 + 30 > 50: page 3 is never loaded.
    expect(r.fb.gotos().filter(isList)).toHaveLength(2);
  });

  it('honours a smaller maxPerSource and stops loading list pages once reached', async () => {
    const r = await run((u) => ({ html: genPage(u.includes('page=2') ? 2 : 1, 30) }), req({ maxPerSource: 5 }));
    expect(listings(r)).toHaveLength(5);
    expect(r.fb.gotos().filter(isList)).toHaveLength(1);
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 5 });
  });

  it('never loads more than 3 list pages, whatever the pages contain', async () => {
    const r = await run((u) => ({ html: genPage(Number(/page=(\d)/.exec(u)?.[1] ?? 1), 3) }));
    expect(r.fb.gotos().filter(isList)).toHaveLength(3);
    expect(listings(r)).toHaveLength(9);
  });

  it('page cap holds with several titles too (3 list pages in all)', async () => {
    const r = await run((u) => ({ html: genPage(u.length % 7, 3) }), req({ titles: ['a1', 'b2', 'c3', 'd4', 'e5'] }));
    expect(r.fb.gotos().filter(isList).length).toBeLessThanOrEqual(3);
  });
});

describe('runFreeWork: detail pages', () => {
  const matching = (i: number) => (i % 2 === 0 ? `Dev Android ${i}` : `Chef cuisinier ${i}`);

  it('opens a detail page only for titles that match a keyword of a requested title', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 4, matching) } : { html: DETAIL }), req({ titles: ['Android Developer'] }));
    const details = r.fb.gotos().filter((u) => !isList(u));
    expect(details).toEqual(['https://www.free-work.com/fr/tech-it/job-mission/x/p1-c0', 'https://www.free-work.com/fr/tech-it/job-mission/x/p1-c2']);
    const ls = listings(r);
    expect(ls).toHaveLength(4);
    expect(ls[0]!.description.startsWith('Contexte\nLa mission vise')).toBe(true); // replaced by the detail text
    expect(ls[1]!.description).toBe('Texte p1-c1'); // unmatched: card text
  });

  it('generic words alone ("developer", "senior", "lead") do not trigger a detail page', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 3, (i) => `Senior Lead Developer ${i}`) } : { html: DETAIL }), req({ titles: ['Android Developer'] }));
    expect(r.fb.gotos().filter((u) => !isList(u))).toEqual([]);
  });

  it('matching is accent- and case-insensitive', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 1, () => 'Ingénieur ANDROID') } : { html: DETAIL }), req({ titles: ['ingenieur android'] }));
    expect(r.fb.gotos().filter((u) => !isList(u))).toHaveLength(1);
  });

  it('no detail page past the cap', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 10, (i) => `Android ${i}`) } : { html: DETAIL }), req({ maxPerSource: 2 }));
    expect(r.fb.gotos().filter((u) => !isList(u))).toHaveLength(2);
    expect(listings(r)).toHaveLength(2);
  });

  it('a detail page that fails (network error) keeps the card listing and goes on', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 2, (i) => `Android ${i}`) } : { throws: 'net::ERR_TIMED_OUT' }), req());
    expect(listings(r).map((l) => l.description)).toEqual(['Texte p1-c0', 'Texte p1-c1']);
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 2 });
    expect(errors(r)).toEqual([]);
  });

  it('a detail page that shows a verification page stops everything as blocked', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 5, (i) => `Android ${i}`) } : { html: BLOCKED }), req());
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'blocked' }]);
    expect(r.events.at(-1)?.type).toBe('source_error');
    expect(r.fb.gotos()).toHaveLength(2); // list page + that one detail page, nothing after
    expect(r.fb.isClosed()).toBe(true);
  });

  it('stops opening detail pages after the detail budget, but still emits every card', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 6, (i) => `Android ${i}`) } : { html: DETAIL }), req(), { detailBudgetMs: 0 });
    expect(r.fb.gotos().filter((u) => !isList(u))).toEqual([]);
    expect(listings(r)).toHaveLength(6);
    expect(errors(r)).toEqual([]);
  });
});

describe('runFreeWork: politeness', () => {
  it('waits at least 1 s before every page load but the first (default delay)', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(Number(/page=(\d)/.exec(u)?.[1] ?? 1), 3, (i) => `Android ${i}`) } : { html: DETAIL }));
    const ev = r.fb.events;
    let loads = 0;
    for (let i = 0; i < ev.length; i++) {
      if (!ev[i]!.startsWith('goto:')) continue;
      loads++;
      if (loads === 1) continue;
      const prev = ev.slice(0, i);
      const lastGoto = prev.map((e) => e.startsWith('goto:')).lastIndexOf(true);
      const sleeps = prev.slice(lastGoto + 1).filter((e) => e.startsWith('sleep:')).map((e) => Number(e.slice(6)));
      expect(sleeps.reduce((a, b) => a + b, 0), `before load #${loads}`).toBeGreaterThanOrEqual(1000);
    }
    expect(loads).toBeGreaterThan(5);
    expect(ev[0]!.startsWith('goto:')).toBe(true); // no pointless wait before the first page
  });
});

describe('runFreeWork: refusals, blocks and layout changes', () => {
  it('a verification page => exactly one source_error blocked, and no further page request', async () => {
    const r = await run(() => ({ html: BLOCKED }));
    expect(types(r)).toEqual(['source_started', 'source_error']);
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'blocked' }]);
    expect(r.fb.gotos()).toEqual([LIST_URL(1)]);
    expect(r.fb.isClosed()).toBe(true);
  });

  it.each([403, 429, 401])('HTTP %i => blocked, one page request only', async (status) => {
    const r = await run(() => ({ status, html: P1 }));
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'blocked' }]);
    expect(listings(r)).toEqual([]);
    expect(r.fb.gotos()).toHaveLength(1);
  });

  it('a login wall => blocked', async () => {
    const r = await run(() => ({ html: LOGIN_WALL }));
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'blocked' }]);
    expect(r.fb.gotos()).toHaveLength(1);
  });

  it('a redirect to /login => blocked, even with a normal-looking page', async () => {
    const r = await run(() => ({ url: 'https://www.free-work.com/fr/login?next=/fr/tech-it/jobs', html: P1 }));
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'blocked' }]);
    expect(listings(r)).toEqual([]);
  });

  it('a redirect to another site => blocked', async () => {
    const r = await run(() => ({ url: 'https://challenge.example.com/verify', html: P1 }));
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'blocked' }]);
    expect(listings(r)).toEqual([]);
  });

  it('blocked on page 2 keeps what was read and stops: no page 3, no source_done', async () => {
    const r = await run((u) => (u === LIST_URL(1, 'zzz') ? { html: P1 } : { status: 429, html: '' }), req({ titles: ['zzz'] }));
    expect(listings(r)).toHaveLength(8);
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'blocked' }]);
    expect(r.events.some((e) => e.type === 'source_done')).toBe(false);
    expect(r.fb.gotos().filter(isList)).toEqual([LIST_URL(1, 'zzz'), LIST_URL(2, 'zzz')]);
  });

  it('the word "captcha" inside a real offer is not a block', async () => {
    const html = genPage(1, 2, () => 'Dev captcha, vérification, trafic inhabituel');
    const r = await run(() => ({ html }), req({ titles: ['zzz'] }));
    expect(errors(r)).toEqual([]);
    expect(listings(r)).toHaveLength(2);
  });

  it('a non-empty page with no recognisable card => changed (not blocked), and reading stops', async () => {
    const r = await run(() => ({ html: EMPTY_PAGE }));
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'changed' }]);
    expect(r.fb.gotos()).toHaveLength(1);
  });

  it('a page that says there is no result => done with 0', async () => {
    const r = await run(() => ({ html: '<html><body><main><h1>Aucune mission ne correspond à votre recherche</h1></main></body></html>' }));
    expect(types(r)).toEqual(['source_started', 'source_done']);
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 0 });
  });

  it('a network error on the first page propagates (the server reports it as changed)', async () => {
    const fb = fakeBrowser(() => ({ throws: 'net::ERR_NAME_NOT_RESOLVED' }));
    const runner = createFreeWorkRunner({ openBrowser: async () => fb.browser, sleep: fb.sleep });
    const events: EngineEvent[] = [];
    await expect(runner(ID, req(), (e) => events.push(e), new AbortController().signal)).rejects.toThrow('ERR_NAME_NOT_RESOLVED');
    expect(fb.isClosed()).toBe(true);
    expect(events.some((e) => e.type === 'source_done' || e.type === 'source_error')).toBe(false);
  });
});

describe('runFreeWork: urls it will and will not visit', () => {
  it('never requests /login, /logout or /fw-deals, even if a card points there', async () => {
    const poisoned = genPage(1, 3, (i) => `Android ${i}`).replace('/fr/tech-it/job-mission/x/p1-c1', '/fr/fw-deals/x').replace('/fr/tech-it/job-mission/x/p1-c2', '/fr/logout');
    const r = await run((u) => (isList(u) ? { html: poisoned } : { html: DETAIL }));
    for (const u of r.fb.gotos()) {
      expect(u).not.toMatch(FORBIDDEN);
      expect(new URL(u).hostname).toBe('www.free-work.com');
    }
    expect(listings(r).map((l) => l.url)).toEqual(['https://www.free-work.com/fr/tech-it/job-mission/x/p1-c0']);
  });

  it('only visits https://www.free-work.com urls on the real fixtures', async () => {
    const r = await run((u) => (isList(u) ? { html: u === LIST_URL(1) ? P1 : P2 } : { html: DETAIL }));
    expect(r.fb.gotos().length).toBeGreaterThan(10);
    for (const u of r.fb.gotos()) expect(u).toMatch(/^https:\/\/www\.free-work\.com\/fr\/tech-it\/(jobs\?|job-mission\/)/);
  });

  it('drops off-site card urls and does not visit them', async () => {
    const html = genPage(1, 2, (i) => `Android ${i}`).replace('/fr/tech-it/job-mission/x/p1-c0', 'https://evil.example.com/fr/tech-it/job-mission/x/p1-c0');
    const r = await run((u) => (isList(u) ? { html } : { html: DETAIL }));
    expect(r.fb.gotos().every((u) => u.startsWith('https://www.free-work.com/'))).toBe(true);
    expect(listings(r)).toHaveLength(1);
  });
});

describe('runFreeWork: cancellation and timeout', () => {
  it('an abort during a page load closes the browser and stops: no events after, no more requests', async () => {
    const ctl = new AbortController();
    const fb = fakeBrowser(() => ({ hang: true }));
    const events: EngineEvent[] = [];
    const runner = createFreeWorkRunner({ openBrowser: async () => fb.browser, sleep: fb.sleep });
    const p = runner(ID, req(), (e) => events.push(e), ctl.signal);
    await new Promise((r) => setTimeout(r, 20));
    expect(fb.gotos()).toHaveLength(1);
    ctl.abort();
    await p;
    expect(fb.isClosed()).toBe(true);
    expect(events.map((e) => e.type)).toEqual(['source_started']);
    expect(fb.gotos()).toHaveLength(1);
  });

  it('an abort between pages stops before the next load', async () => {
    const ctl = new AbortController();
    const fb = fakeBrowser(() => ({ html: genPage(1, 3) }));
    const events: EngineEvent[] = [];
    const runner = createFreeWorkRunner({
      openBrowser: async () => fb.browser,
      sleep: async (ms) => {
        fb.events.push(`sleep:${ms}`);
        ctl.abort();
      },
    });
    await runner(ID, req({ titles: ['zzz'] }), (e) => events.push(e), ctl.signal);
    expect(fb.gotos()).toHaveLength(1);
    expect(fb.isClosed()).toBe(true);
    expect(events.some((e) => e.type === 'source_done' || e.type === 'source_error')).toBe(false);
  });

  it('an already aborted signal opens nothing', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const r = await run(() => ({ html: P1 }), req(), { signal: ctl.signal });
    expect(r.fb.gotos()).toEqual([]);
    expect(r.events.some((e) => e.type === 'source_done' || e.type === 'source_error')).toBe(false);
  });

  it('the per-source timeout => exactly one source_error timeout, browser closed', async () => {
    const r = await run(() => ({ hang: true }), req(), { timeoutMs: 30 });
    expect(types(r)).toEqual(['source_started', 'source_error']);
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'timeout' }]);
    expect(r.fb.isClosed()).toBe(true);
  });

  it('the timeout keeps the listings already emitted', async () => {
    const r = await run((u) => (u === LIST_URL(1, 'zzz') ? { html: genPage(1, 3) } : { hang: true }), req({ titles: ['zzz'] }), { timeoutMs: 60 });
    expect(listings(r)).toHaveLength(3);
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'timeout' }]);
  });
});

describe('browser.ts', () => {
  it('blocks images, fonts, media and stylesheets, nothing else', () => {
    for (const t of ['image', 'font', 'media', 'stylesheet']) expect(shouldBlockResource(t)).toBe(true);
    for (const t of ['document', 'script', 'xhr', 'fetch', 'other']) expect(shouldBlockResource(t)).toBe(false);
  });

  it('uses the honest default Chromium: no user agent, stealth, proxy or profile', () => {
    const src = fs.readFileSync(path.join(here, '..', 'src', 'browser.ts'), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(src).not.toMatch(/userAgent|stealth|proxy|launchPersistentContext|userDataDir|addInitScript|webdriver|channel\s*:/i);
    expect(src).toMatch(/chromium\.launch\(/);
    expect(src).toMatch(/newContext\(/);
  });
});

describe('fix round 1: honest HTTP errors and empty results', () => {
  it('503 with a verification page on page 1 => one blocked, nothing more', async () => {
    const r = await run(() => ({ status: 503, html: BLOCKED }));
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'blocked' }]);
    expect(r.fb.gotos()).toHaveLength(1);
    expect(r.events.some((e) => e.type === 'source_done')).toBe(false);
  });

  it('503 with a verification page on page 2 => blocked, no page 3, no source_done', async () => {
    const r = await run((u) => (u === LIST_URL(1) ? { html: genPage(1, 3) } : { status: 503, html: BLOCKED }));
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'blocked' }]);
    expect(r.fb.gotos().filter(isList)).toEqual([LIST_URL(1), LIST_URL(2)]);
    expect(r.events.some((e) => e.type === 'source_done')).toBe(false);
    expect(listings(r)).toHaveLength(3);
  });

  it('a plain 500 on page 1 => changed', async () => {
    const r = await run(() => ({ status: 500, html: '<html><body>Erreur</body></html>' }));
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'changed' }]);
  });

  it('a plain 500 on page 2 => source_error, never a silent source_done', async () => {
    const r = await run((u) => (u === LIST_URL(1) ? { html: genPage(1, 3) } : { status: 500, html: '<html><body>Erreur</body></html>' }));
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'changed' }]);
    expect(r.events.some((e) => e.type === 'source_done')).toBe(false);
    expect(r.fb.gotos().filter(isList)).toHaveLength(2);
  });

  it('the no-results phrase only in a footer + zero cards => changed', async () => {
    const html = '<html><body><main><h1>Missions</h1></main><footer><p>Aucune offre ne vous convient ? Créez une alerte.</p></footer></body></html>';
    const r = await run(() => ({ html }));
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'changed' }]);
  });

  it('the no-results phrase inside <main> + zero cards => done with 0', async () => {
    const html = '<html><body><main><h1>Missions</h1><p>Aucune mission ne correspond à votre recherche.</p></main><footer>x</footer></body></html>';
    const r = await run(() => ({ html }));
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 0 });
  });
});

describe('fix round 1: detail failures and keywords', () => {
  it('after the first network failure on a detail page, no more detail pages; cards still sent', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 5, (i) => `Android ${i}`) } : { throws: 'net::ERR_CONNECTION_RESET' }));
    expect(r.fb.gotos().filter((u) => !isList(u))).toHaveLength(1);
    expect(listings(r)).toHaveLength(5);
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 5 });
  });

  it('keywords come only from the titles actually searched (the first 3)', async () => {
    const r = await run(
      (u) => (isList(u) ? { html: genPage(1, 2, () => 'Poste Zebulon') } : { html: DETAIL }),
      req({ titles: ['Android', 'Kotlin', 'Compose', 'Zebulon'] }),
    );
    expect(r.fb.gotos().filter((u) => !isList(u))).toEqual([]);
  });

  it('logs the real error message and maps a missing Chromium to a clear French message', async () => {
    const logs: string[] = [];
    const runner = createFreeWorkRunner({
      openBrowser: async () => {
        throw new Error("browserType.launch: Executable doesn't exist at C:/x/chrome.exe\n secret path");
      },
      log: (m) => logs.push(m),
    });
    await expect(runner(ID, req(), () => {}, new AbortController().signal)).rejects.toThrow();
    expect(logs).toEqual(["Free-Work : Chromium n'est pas installé : npx playwright install chromium"]);
  });
});
