import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { EngineEvent, SearchRequest } from '../../src/search/protocol';
import { CODEUR_SOURCE_ID, createCodeurRunner, MAX_DETAIL_PAGES, MAX_LIST_PAGES, MAX_LISTINGS_PER_RUN, SOURCE_TIMEOUT_MS } from '../src/sources/codeur';
import { fakeBrowser, type FakeBrowser, type FakeResponse } from './fakeBrowser';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): string => fs.readFileSync(path.join(here, 'fixtures', name), 'utf8');
const P1 = fixture('codeur-list-p1.html');
const P2 = fixture('codeur-list-p2.html');
const DETAIL = fixture('codeur-detail-cartino.html');
const BLOCKED = fixture('blocked.html');
const LOGIN_WALL = fixture('login-wall.html');

const ID = CODEUR_SOURCE_ID;
const req = (over: Partial<SearchRequest> = {}): SearchRequest => ({ titles: ['Flutter'], sourceIds: [ID], maxPerSource: 50, zone: 'France', ...over });

const LIST = (page = 1): string => (page > 1 ? `https://www.codeur.com/projects?page=${page}` : 'https://www.codeur.com/projects');
const isList = (u: string): boolean => /^https:\/\/www\.codeur\.com\/projects(\?page=\d+)?$/.test(u);

function genCard(n: number, title: string): string {
  return `<a class="block group flex flex-col" rel="nofollow" href="/projects/${n}-p${n}"><div><h3>${title}</h3><span class="ml-2">Il y a 2 jours</span></div><div><span class="inline-flex rounded-md bg-green-50">Ouvert</span></div><div class="line-clamp-3">Texte ${n}</div></a>`;
}
/** A list page of `n` distinct cards; titles come from `titleOf`. */
function genPage(pageNo: number, n: number, titleOf = (i: number) => `Projet ${pageNo}-${i}`): string {
  const cards = Array.from({ length: n }, (_, i) => genCard(pageNo * 1000 + i, titleOf(i))).join('\n');
  return `<!doctype html><html><head><title>Tous les projets</title></head><body><main>${cards}</main></body></html>`;
}
// Checked by hand against the fixtures: the open projects that mention Flutter (491968 also does, but is "En cours").
const EXPECTED_FLUTTER_IDS = ['codeur:490431', 'codeur:492006', 'codeur:472417'];
const EMPTY_PAGE = '<!doctype html><html><head><title>Tous les projets</title></head><body><main><p>Aucun projet.</p></main></body></html>';

interface Run {
  events: EngineEvent[];
  fb: FakeBrowser;
}
async function run(route: (url: string, nth: number) => FakeResponse, request = req(), opts: { signal?: AbortSignal; timeoutMs?: number; detailBudgetMs?: number } = {}): Promise<Run> {
  const fb = fakeBrowser(route);
  const events: EngineEvent[] = [];
  const runner = createCodeurRunner({
    openBrowser: async () => fb.browser,
    sleep: fb.sleep,
    now: () => new Date('2026-11-02T12:00:00Z'),
    ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
    ...(opts.detailBudgetMs !== undefined ? { detailBudgetMs: opts.detailBudgetMs } : {}),
  });
  await runner(ID, request, (e) => events.push(e), opts.signal ?? new AbortController().signal);
  return { events, fb };
}
const types = (r: Run): string[] => r.events.map((e) => e.type);
const errors = (r: Run): EngineEvent[] => r.events.filter((e) => e.type === 'source_error');
const listings = (r: Run) => r.events.flatMap((e) => (e.type === 'listing' ? [e.listing] : []));

describe('constants', () => {
  it('politeness constants', () => {
    expect(MAX_LISTINGS_PER_RUN).toBe(50);
    expect(MAX_LIST_PAGES).toBe(3);
    expect(MAX_DETAIL_PAGES).toBe(15);
    expect(SOURCE_TIMEOUT_MS).toBe(90_000);
  });
  it('the source id is the one of the catalogue', () => {
    expect(ID).toBe('codeur');
    const catalogue = fs.readFileSync(path.join(here, '..', '..', 'src', 'search', 'sources.ts'), 'utf8');
    expect(catalogue).toMatch(/id: 'codeur', label: 'Codeur\.com', kind: 'engine'/);
  });
});

describe('runCodeur: normal reading', () => {
  it('reads the public list, keeps the projects that match the keywords locally, never uses a search query', async () => {
    const r = await run((u) => (u === LIST(1) ? { html: P1 } : u === LIST(2) ? { html: P2 } : u === LIST(3) ? { html: EMPTY_PAGE } : { html: DETAIL }));
    expect(r.events[0]).toEqual({ type: 'source_started', sourceId: ID });
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 3 });
    expect(listings(r).map((l) => l.id)).toEqual(EXPECTED_FLUTTER_IDS);
    // no address with a query other than ?page=N
    for (const u of r.fb.gotos()) expect(u).not.toMatch(/\?(?!page=\d+$)/);
    expect(r.fb.isClosed()).toBe(true);
    expect(r.fb.opened()).toBe(1);
  });

  it('a detail page replaces the card text and gives the exact date', async () => {
    const html = genPage(1, 1, () => 'Mission Flutter');
    const r = await run((u) => (isList(u) ? { html } : { html: DETAIL }));
    const l = listings(r)[0]!;
    expect(l.description.startsWith('Titre : Développeur(se) pour une plateforme')).toBe(true);
    expect(l.postedAt).toBe('2026-10-25');
  });

  it('a project that matches nothing is not emitted and has no detail page', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 4, (i) => (i === 2 ? 'Appli Flutter' : 'Montage vidéo')) } : { html: DETAIL }));
    expect(listings(r)).toHaveLength(1);
    expect(r.fb.gotos().filter((u) => !isList(u))).toHaveLength(1);
  });

  it('nothing matching in the pages read => done with 0 (a real answer, not an error)', async () => {
    const r = await run(() => ({ html: genPage(1, 5) }));
    expect(listings(r)).toEqual([]);
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 0 });
    expect(errors(r)).toEqual([]);
  });

  it('keywords from several titles all count; generic words alone do not', async () => {
    const html = genPage(1, 3, (i) => ['Expert Kotlin', 'Senior Lead Developer', 'Chef cuisinier'][i]!);
    const r = await run((u) => (isList(u) ? { html } : { html: DETAIL }), req({ titles: ['Android Developer', 'Kotlin'] }));
    expect(listings(r).map((l) => l.title)).toEqual(['Expert Kotlin']);
  });

  it('a rejected id is not run', async () => {
    const fb = fakeBrowser(() => ({ html: P1 }));
    const runner = createCodeurRunner({ openBrowser: async () => fb.browser, sleep: fb.sleep });
    await expect(runner('free-work', req(), () => {}, new AbortController().signal)).rejects.toThrow();
    expect(fb.gotos()).toEqual([]);
  });

  it('no title or a zero cap reads nothing', async () => {
    const r1 = await run(() => ({ html: P1 }), req({ titles: ['  '] }));
    expect(r1.fb.gotos()).toEqual([]);
    expect(r1.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 0 });
    const r2 = await run(() => ({ html: P1 }), req({ maxPerSource: 0 }));
    expect(r2.fb.gotos()).toEqual([]);
  });
});

describe('runCodeur: caps and politeness', () => {
  it('never loads more than 3 list pages', async () => {
    const r = await run((u) => ({ html: genPage(Number(/page=(\d)/.exec(u)?.[1] ?? 1), 3) }));
    expect(r.fb.gotos().filter(isList)).toEqual([LIST(1), LIST(2), LIST(3)]);
  });

  it('never exceeds the requested count, nor 50', async () => {
    const all = (i: number): string => `Flutter ${i}`;
    const r = await run((u) => (isList(u) ? { html: genPage(Number(/page=(\d)/.exec(u)?.[1] ?? 1), 30, all) } : { html: DETAIL }), req({ maxPerSource: 200 }));
    expect(listings(r)).toHaveLength(50);
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 50 });
    const small = await run((u) => (isList(u) ? { html: genPage(1, 30, all) } : { html: DETAIL }), req({ maxPerSource: 4 }));
    expect(listings(small)).toHaveLength(4);
    expect(small.fb.gotos().filter(isList)).toHaveLength(1);
  });

  it('opens at most 15 detail pages; the other matching projects are still emitted from their card', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 30, (i) => `Flutter ${i}`) } : { html: DETAIL }));
    expect(r.fb.gotos().filter((u) => !isList(u))).toHaveLength(MAX_DETAIL_PAGES);
    expect(listings(r)).toHaveLength(30);
    expect(listings(r)[20]!.description).toContain('Texte 1020');
  });

  it('waits at least 1 s before every page load but the first', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 2, (i) => `Flutter ${i}`) } : { html: DETAIL }));
    const ev = r.fb.events;
    const gotoIdx = ev.map((e, i) => (e.startsWith('goto:') ? i : -1)).filter((i) => i >= 0);
    expect(ev[gotoIdx[0]! - 1]?.startsWith('sleep:')).not.toBe(true);
    for (const i of gotoIdx.slice(1)) {
      expect(ev[i - 1]).toMatch(/^sleep:(\d+)$/);
      expect(Number(/(\d+)/.exec(ev[i - 1]!)![1])).toBeGreaterThanOrEqual(1000);
    }
  });

  it('stops opening detail pages after the detail budget, still emitting the cards', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 4, (i) => `Flutter ${i}`) } : { html: DETAIL }), req(), { detailBudgetMs: 0 });
    expect(r.fb.gotos().filter((u) => !isList(u))).toEqual([]);
    expect(listings(r)).toHaveLength(4);
  });

  it('after one network failure on a detail page, no more detail pages; cards still sent', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 3, (i) => `Flutter ${i}`) } : { throws: 'net::ERR_TIMED_OUT' }));
    expect(r.fb.gotos().filter((u) => !isList(u))).toHaveLength(1);
    expect(listings(r)).toHaveLength(3);
    expect(errors(r)).toEqual([]);
  });
});

describe('runCodeur: refusals, blocks and layout changes', () => {
  const blockedEvents = [{ type: 'source_error', sourceId: ID, reason: 'blocked' }];

  it.each([401, 403, 429])('HTTP %i on the list => blocked, no more request', async (status) => {
    const r = await run(() => ({ status, html: '<html><body>no</body></html>' }));
    expect(errors(r)).toEqual(blockedEvents);
    expect(r.fb.gotos()).toHaveLength(1);
    expect(types(r)).toEqual(['source_started', 'source_error']);
  });

  it('a verification page => blocked, with or without a 4xx/5xx', async () => {
    for (const status of [200, 503, 403]) {
      const r = await run(() => ({ status, html: BLOCKED }));
      expect(errors(r), String(status)).toEqual(blockedEvents);
      expect(r.fb.gotos()).toHaveLength(1);
    }
  });

  it('a login wall => blocked', async () => {
    const r = await run(() => ({ html: LOGIN_WALL }));
    expect(errors(r)).toEqual(blockedEvents);
  });

  it('a redirect to the sign-in page, or to another site => blocked', async () => {
    const a = await run((u) => ({ url: 'https://www.codeur.com/users/sign_in?return_to=' + encodeURIComponent(u), html: P1 }));
    expect(errors(a)).toEqual(blockedEvents);
    const b = await run(() => ({ url: 'https://evil.example/projects', html: P1 }));
    expect(errors(b)).toEqual(blockedEvents);
  });

  it('a redirect to a Cloudflare challenge page (even a 200) is blocked', async () => {
    const r = await run(() => ({ status: 403, html: '<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>' }));
    expect(errors(r)).toEqual(blockedEvents);
  });

  it('blocked on page 2 keeps what was read, stops, and sends no source_done', async () => {
    const r = await run((u) => (u === LIST(1) ? { html: genPage(1, 3, (i) => `Flutter ${i}`) } : u === LIST(2) ? { status: 429, html: '' } : { html: DETAIL }));
    expect(listings(r)).toHaveLength(3);
    expect(errors(r)).toEqual(blockedEvents);
    expect(types(r).includes('source_done')).toBe(false);
    expect(r.fb.gotos().filter(isList)).toEqual([LIST(1), LIST(2)]);
  });

  it('a detail page that shows a verification page stops everything as blocked', async () => {
    const r = await run((u) => (isList(u) ? { html: genPage(1, 5, (i) => `Flutter ${i}`) } : { html: BLOCKED }));
    expect(errors(r)).toEqual(blockedEvents);
    expect(r.fb.gotos()).toHaveLength(2);
    expect(r.fb.isClosed()).toBe(true);
  });

  it('the word "captcha" inside a real project is not a block', async () => {
    const html = genPage(1, 1, () => 'Flutter captcha reCAPTCHA solver');
    const r = await run((u) => (isList(u) ? { html } : { html: DETAIL }));
    expect(errors(r)).toEqual([]);
    expect(listings(r)).toHaveLength(1);
  });

  it('a non-empty first page with no recognisable card => changed (not blocked, not 0 results)', async () => {
    const r = await run(() => ({ html: '<html><body><main><h1>Nouveau site</h1><p>Rien de connu ici</p></main></body></html>' }));
    expect(errors(r)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'changed' }]);
    expect(types(r).includes('source_done')).toBe(false);
  });

  it('an empty page 2 ends the reading with what was read', async () => {
    const r = await run((u) => (u === LIST(1) ? { html: genPage(1, 2, (i) => `Flutter ${i}`) } : { html: EMPTY_PAGE }));
    expect(r.events.at(-1)).toEqual({ type: 'source_done', sourceId: ID, count: 2 });
    expect(r.fb.gotos().filter(isList)).toEqual([LIST(1), LIST(2)]);
  });

  it('a plain 500 on a list page is changed, never a silent done', async () => {
    const r1 = await run(() => ({ status: 500, html: '<html><body>Erreur</body></html>' }));
    expect(errors(r1)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'changed' }]);
    const r2 = await run((u) => (u === LIST(1) ? { html: genPage(1, 2) } : { status: 500, html: 'x' }));
    expect(errors(r2)).toEqual([{ type: 'source_error', sourceId: ID, reason: 'changed' }]);
    expect(types(r2).includes('source_done')).toBe(false);
  });

  it('a network error on the first page propagates (the server reports it)', async () => {
    const fb = fakeBrowser(() => ({ throws: 'net::ERR_CONNECTION_REFUSED' }));
    const runner = createCodeurRunner({ openBrowser: async () => fb.browser, sleep: fb.sleep, log: () => {} });
    const events: EngineEvent[] = [];
    await expect(runner(ID, req(), (e) => events.push(e), new AbortController().signal)).rejects.toThrow('ERR_CONNECTION_REFUSED');
    expect(fb.isClosed()).toBe(true);
  });
});

describe('runCodeur: urls it will and will not visit', () => {
  it('only visits https://www.codeur.com list pages and project pages, never /users/*, never a query other than ?page', async () => {
    const r = await run((u) => (u === LIST(1) ? { html: P1 } : u === LIST(2) ? { html: P2 } : isList(u) ? { html: EMPTY_PAGE } : { html: DETAIL }));
    for (const u of r.fb.gotos()) {
      expect(u).toMatch(/^https:\/\/www\.codeur\.com\/projects(\?page=\d+|\/\d+(-[a-z0-9-]+)?)?$/);
    }
  });

  it('drops off-site card urls and does not visit them', async () => {
    const html = `<html><body><main>${genCard(1, 'Flutter ok').replace('/projects/1-p1', 'https://evil.example/projects/1-p1')}${genCard(2, 'Flutter two')}</main></body></html>`;
    const r = await run((u) => (isList(u) ? { html } : { html: DETAIL }));
    expect(listings(r).map((l) => l.id)).toEqual(['codeur:2']);
    expect(r.fb.gotos().every((u) => u.startsWith('https://www.codeur.com/'))).toBe(true);
  });
});

describe('runCodeur: cancellation and timeout', () => {
  it('an already aborted signal opens nothing', async () => {
    const ac = new AbortController();
    ac.abort();
    const r = await run(() => ({ html: P1 }), req(), { signal: ac.signal });
    expect(r.fb.opened()).toBe(0);
    expect(r.events).toEqual([]);
  });

  it('an abort during a page load closes the browser and stops: no event after', async () => {
    const ac = new AbortController();
    const fb = fakeBrowser(() => ({ hang: true }));
    const events: EngineEvent[] = [];
    const runner = createCodeurRunner({ openBrowser: async () => fb.browser, sleep: fb.sleep });
    const p = runner(ID, req(), (e) => events.push(e), ac.signal);
    await new Promise((r) => setTimeout(r, 20));
    ac.abort();
    await p;
    expect(events).toEqual([{ type: 'source_started', sourceId: ID }]);
    expect(fb.isClosed()).toBe(true);
  });

  it('the per-source timeout => exactly one source_error timeout, browser closed, listings kept', async () => {
    const fb = fakeBrowser((u) => (u === LIST(1) ? { html: genPage(1, 2, (i) => `Flutter ${i}`) } : { hang: true }));
    const events: EngineEvent[] = [];
    const runner = createCodeurRunner({ openBrowser: async () => fb.browser, sleep: fb.sleep, timeoutMs: 80, detailBudgetMs: 0 });
    await runner(ID, req(), (e) => events.push(e), new AbortController().signal);
    expect(events.filter((e) => e.type === 'listing')).toHaveLength(2);
    expect(events.filter((e) => e.type === 'source_error')).toEqual([{ type: 'source_error', sourceId: ID, reason: 'timeout' }]);
    expect(fb.isClosed()).toBe(true);
  });
});
