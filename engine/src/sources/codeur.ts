// Codeur.com reader (personal use on Walid's own computer, decision of 2026-11-02).
// Why this site may be read: its terms of use (art. 5, "Intégrité du système") only forbid
// harming or overloading the site, and its public list /projects needs no login. See
// engine/SOURCES.md for the sentences quoted and the date.
//
// robots.txt of the site: `Disallow: /system/projects/` and `Disallow: /*?*` with
// `Allow: /*?page=*`. So this file reads ONLY /projects, /projects?page=N and a project
// page /projects/<number>[-slug], never any other query string (no `?query=`, no `?q=`):
// the keywords are applied locally, to what the public list already shows.
//
// What this file does NOT do, on purpose, and must never do: hide that it is a robot, get
// around a block, retry after a refusal, solve a verification, log in, or visit
// /users/*. A block ends the reading of the source immediately.

import type { EngineEvent, SearchRequest } from '../../../src/search/protocol';
import type { Listing } from '../../../src/search/types';
import { openBrowser, type BrowserLike, type PageLike } from '../browser';
import type { SourceRunner } from '../server';
import { describeError, fold, keywordsOf, looksBlocked, realSleep } from './freework';
import { findAll, findFirst, hasClass, parseHtml, squash, squashLines, textOf, type El } from './html';

/** Same id as the catalogue entry of the site (src/search/sources.ts): the site sends this one. */
export const CODEUR_SOURCE_ID = 'codeur';
export const CODEUR_HOMEPAGE = 'https://www.codeur.com/projects';

export const MAX_LISTINGS_PER_RUN = 50;
export const MAX_LIST_PAGES = 3;
/** Project pages opened for the matching projects (the card text is cut after three lines). */
export const MAX_DETAIL_PAGES = 15;
export const MIN_DELAY_MS = 1000;
export const SOURCE_TIMEOUT_MS = 90_000;
/** After this long, detail pages are no longer opened (the cards are still sent). */
export const DETAIL_BUDGET_MS = 60_000;
const NAV_TIMEOUT_MS = 30_000;

/** The only hosts the browser may contact while reading this site. */
export const CODEUR_HOSTS = ['codeur.com'] as const;
const HOSTS = new Set(['www.codeur.com', 'codeur.com']);
const PROJECT_PATH = /^\/projects\/\d+(?:-[\w-]*)?$/;
const REFUSED_PATH = /^\/(?:users|login|connexion|sign_in)(?:\/|$)/i;

// Caps mirror cleanListing() in server.ts.
const MAX_ID = 200;
const MAX_TITLE = 200;
const MAX_URL = 500;
const MAX_DESC = 6000;

// ---------------------------------------------------------------- parsing helpers

/** A project address: https, codeur.com only, /projects/<number>[-slug], query and fragment dropped. */
function safeProjectUrl(href: string | undefined): string | undefined {
  if (!href) return undefined;
  let u: URL;
  try {
    u = new URL(href.trim(), 'https://www.codeur.com');
  } catch {
    return undefined;
  }
  if (u.protocol !== 'https:' || !HOSTS.has(u.hostname) || u.port !== '' || u.username !== '' || u.password !== '') return undefined;
  if (!PROJECT_PATH.test(u.pathname)) return undefined;
  const out = 'https://www.codeur.com' + u.pathname;
  return out.length <= MAX_URL ? out : undefined;
}

/**
 * "Moins de 200 €/jour", "500 € à 800 €/jour": a day rate. "Moins de 500 €", "1 000 € à
 * 10 000 €" is the budget of a whole project, not a rate: undefined.
 */
function parseDayRate(text: string): Listing['rate'] | undefined {
  const t = fold(text).replace(/(\d)\s(?=\d{3}\b)/g, '$1');
  if (!/(€|eur)\s*\/\s*jour/.test(t)) return undefined;
  const nums = [...t.matchAll(/(\d+(?:[.,]\d+)?)/g)].map((m) => parseFloat(m[1]!.replace(',', '.'))).filter((n) => Number.isFinite(n) && n > 0);
  if (nums.length < 1 || nums.length > 2) return undefined;
  if (nums.length === 2) return { min: Math.min(...nums), max: Math.max(...nums), unit: 'day', currency: 'EUR' };
  const n = nums[0]!;
  if (/\bmoins de\b|\bjusqu/.test(t)) return { max: n, unit: 'day', currency: 'EUR' };
  if (/\bet plus\b|\bplus de\b|\bau moins\b/.test(t)) return { min: n, unit: 'day', currency: 'EUR' };
  return { min: n, max: n, unit: 'day', currency: 'EUR' };
}

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** "Il y a 3 heures", "Il y a 4 jours", "Il y a une semaine": a day. Months are not guessed. */
function relativeDay(text: string, now: Date): string | undefined {
  const m = /^il y a (\d+|un|une) (minute|heure|jour|semaine)s?$/.exec(fold(squash(text)));
  if (!m) return undefined;
  const n = m[1] === 'un' || m[1] === 'une' ? 1 : Number(m[1]);
  const unit = m[2];
  const ms = unit === 'minute' ? n * 60_000 : unit === 'heure' ? n * 3_600_000 : unit === 'jour' ? n * 86_400_000 : n * 7 * 86_400_000;
  return ymd(new Date(now.getTime() - ms));
}

const MONTHS = ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'];

/** "25 octobre 2026 à 21h45" -> 2026-10-25. */
function frenchDate(text: string): string | undefined {
  const m = /(\d{1,2})\s+([a-z]+)\s+(\d{4})/.exec(fold(squash(text)));
  if (!m) return undefined;
  const mo = MONTHS.indexOf(m[2]!);
  if (mo < 0) return undefined;
  const [d, y] = [Number(m[1]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo || date.getUTCDate() !== d) return undefined;
  return ymd(date);
}

// ---------------------------------------------------------------- pure parsers

/**
 * The open projects of a Codeur.com list page. Pure: no network, no side effect, never
 * throws. `now` only serves the relative dates ("Il y a 3 jours").
 */
export function parseCodeurList(html: string, now: Date = new Date()): Listing[] {
  let root: El;
  try {
    root = parseHtml(html);
  } catch {
    return [];
  }
  const out: Listing[] = [];
  const seen = new Set<string>();
  for (const a of findAll(root, (e) => e.tag === 'a' && /\/projects\/\d/.test(e.attrs.href ?? ''))) {
    const h3 = findFirst(a, (e) => e.tag === 'h3');
    if (!h3) continue;
    const url = safeProjectUrl(a.attrs.href);
    if (!url) continue;
    const title = squash(textOf(h3)).slice(0, MAX_TITLE);
    if (!title) continue;
    const num = /\/projects\/(\d+)/.exec(url)![1]!;
    const id = `codeur:${num}`.slice(0, MAX_ID);
    if (seen.has(id)) continue;
    seen.add(id);

    // Only "Ouvert" projects still take offers ("En cours": already given to someone).
    const status = findFirst(a, (e) => e.tag === 'span' && hasClass(e, 'rounded-md') && e.attrs.title === undefined);
    if (status && fold(squash(textOf(status))) !== 'ouvert') continue;

    const when = findFirst(a, (e) => e.tag === 'span' && hasClass(e, 'ml-2'));
    const postedAt = when ? relativeDay(textOf(when), now) : undefined;
    const budgetEl = findFirst(a, (e) => e.tag === 'span' && e.attrs.title === 'Budget');
    const budget = budgetEl ? squash(textOf(budgetEl)) : '';
    const rate = budget ? parseDayRate(budget) : undefined;
    const descEl = findFirst(a, (e) => hasClass(e, 'line-clamp-3'));
    const body = descEl ? squashLines(textOf(descEl, true)) : '';
    const tags = findAll(a, (e) => e.tag === 'span' && hasClass(e, 'bg-gray-50'))
      .map((e) => squash(textOf(e)))
      .filter(Boolean);
    const extra: string[] = [];
    if (budget) extra.push(`Budget indicatif : ${budget}`);
    if (tags.length > 0) extra.push(`Compétences : ${tags.join(', ')}`);
    const description = [body, ...extra].filter(Boolean).join('\n').slice(0, MAX_DESC) || title;

    const l: Listing = { id, sourceId: CODEUR_SOURCE_ID, title } as Listing;
    // `company` stays undefined: the client of a project is not shown without an account.
    l.url = url;
    l.contract = 'freelance';
    l.remote = 'unknown';
    if (rate) l.rate = rate;
    if (postedAt) l.postedAt = postedAt;
    l.description = description;
    l.lang = 'fr';
    out.push(l);
  }
  return out;
}

export interface CodeurDetail {
  description: string;
  postedAt?: string;
}

/** The full text of a project page, and its publication date. Pure. */
export function parseCodeurDetail(html: string): CodeurDetail {
  let root: El;
  try {
    root = parseHtml(html);
  } catch {
    return { description: '' };
  }
  const box = findFirst(root, (e) => hasClass(e, 'project-description'));
  const content = box ? (findFirst(box, (e) => hasClass(e, 'content')) ?? box) : undefined;
  const description = content ? squashLines(textOf(content, true)).slice(0, MAX_DESC) : '';
  const out: CodeurDetail = { description };
  const pub = findFirst(root, (e) => e.tag === 'p' && /^publication\b/.test(fold(squash(textOf(e)))));
  const postedAt = pub ? frenchDate(textOf(pub)) : undefined;
  if (postedAt) out.postedAt = postedAt;
  return out;
}

// ---------------------------------------------------------------- local keyword filter

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Whether a project mentions one of the keywords, at the start of a word, in its title or
 * its text (accents and case ignored). No keyword: nothing matches.
 */
export function matchesKeywords(l: { title: string; description: string }, keywords: string[]): boolean {
  const text = fold(`${l.title}\n${l.description}`);
  return keywords.some((k) => {
    const kw = fold(k);
    if (!kw) return false;
    try {
      return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(kw)}`, 'u').test(text);
    } catch {
      return false;
    }
  });
}

// ---------------------------------------------------------------- addresses

/** The public list, or one numbered page of it: the only list addresses ever requested. */
export function buildListUrl(pageNo: number): string {
  return pageNo > 1 ? `https://www.codeur.com/projects?page=${Math.floor(pageNo)}` : 'https://www.codeur.com/projects';
}

/**
 * Every page the engine loads goes through here: https, codeur.com, and only /projects,
 * /projects?page=N or /projects/<number>[-slug] with no query (robots.txt: `Disallow: /*?*`
 * except `?page=`; `Disallow: /system/projects/`).
 */
export function assertVisitable(url: string): void {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error('Adresse refusée');
  }
  const okHost = u.protocol === 'https:' && HOSTS.has(u.hostname) && u.port === '' && u.username === '' && u.password === '' && u.hash === '';
  const list = u.pathname === '/projects' && (u.search === '' || /^\?page=\d{1,3}$/.test(u.search));
  const project = PROJECT_PATH.test(u.pathname) && u.search === '';
  if (!okHost || !(list || project)) throw new Error('Adresse refusée');
}

// ---------------------------------------------------------------- runner

export interface CodeurDeps {
  /** Where the real error message of a failed run is written. Default: console.error. */
  log?: (message: string) => void;
  openBrowser?: () => Promise<BrowserLike>;
  /** Waits `ms`, or returns early when `signal` aborts. Replaced by a recorder in tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => Date;
  timeoutMs?: number;
  detailBudgetMs?: number;
}

type Outcome = { kind: 'done'; count: number } | { kind: 'error'; reason: 'blocked' | 'changed' };

export function createCodeurRunner(deps: CodeurDeps = {}): SourceRunner {
  const open = deps.openBrowser ?? (() => openBrowser(CODEUR_HOSTS));
  const sleep = deps.sleep ?? realSleep;
  const now = deps.now ?? (() => new Date());
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const detailBudgetMs = deps.detailBudgetMs ?? DETAIL_BUDGET_MS;
  const log = deps.log ?? ((m: string) => console.error(m));

  return async (id: string, req: SearchRequest, emit: (e: EngineEvent) => void, signal: AbortSignal): Promise<void> => {
    if (id !== CODEUR_SOURCE_ID) throw new Error(`Source non prise en charge : ${id}`);
    if (signal.aborted) return;

    const ctl = new AbortController();
    let timedOut = false;
    let finished = false;
    let browser: BrowserLike | undefined;
    const safeEmit = (e: EngineEvent): void => {
      if (!finished) emit(e);
    };
    const aborted = new Promise<'aborted'>((r) => ctl.signal.addEventListener('abort', () => r('aborted'), { once: true }));
    // As soon as anything aborts (the caller, or our own timeout), the browser is closed:
    // that also cancels a page load in progress.
    ctl.signal.addEventListener('abort', () => void browser?.close().catch(() => {}), { once: true });
    const onOuterAbort = (): void => ctl.abort();
    signal.addEventListener('abort', onOuterAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, timeoutMs);
    const startedAt = Date.now();

    try {
      safeEmit({ type: 'source_started', sourceId: CODEUR_SOURCE_ID });

      const opening = open();
      const first = await Promise.race([opening, aborted]);
      if (first === 'aborted') {
        void opening.then((b) => b.close()).catch(() => {});
      } else {
        browser = first;
        const body = readAll(browser, req, safeEmit, ctl.signal, { sleep, now, startedAt, detailBudgetMs });
        const result = await Promise.race([
          body.catch((err: unknown) => {
            if (ctl.signal.aborted) return 'aborted' as const;
            throw err;
          }),
          aborted,
        ]);
        if (result !== 'aborted' && !ctl.signal.aborted) {
          if (result.kind === 'done') safeEmit({ type: 'source_done', sourceId: CODEUR_SOURCE_ID, count: result.count });
          else safeEmit({ type: 'source_error', sourceId: CODEUR_SOURCE_ID, reason: result.reason });
        }
      }
      if (ctl.signal.aborted && timedOut && !signal.aborted) {
        safeEmit({ type: 'source_error', sourceId: CODEUR_SOURCE_ID, reason: 'timeout' });
      }
    } catch (err) {
      if (!signal.aborted) log(`Codeur.com : ${describeError(err)}`);
      throw err;
    } finally {
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onOuterAbort);
      await browser?.close().catch(() => {});
    }
  };
}

interface Ctx {
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  now: () => Date;
  startedAt: number;
  detailBudgetMs: number;
}

interface Loaded {
  html: string;
  status: number | null;
  finalUrl: string;
}

async function readAll(browser: BrowserLike, req: SearchRequest, emit: (e: EngineEvent) => void, signal: AbortSignal, ctx: Ctx): Promise<Outcome> {
  const cap = Math.max(0, Math.min(MAX_LISTINGS_PER_RUN, Math.floor(req.maxPerSource)));
  const titles = [...new Set(req.titles.map((t) => t.trim()).filter(Boolean))].slice(0, MAX_LIST_PAGES);
  if (titles.length === 0 || cap === 0) return { kind: 'done', count: 0 };
  const keywords = keywordsOf(titles);

  const page: PageLike = await browser.newPage();
  let loads = 0;

  /** One page load, at least MIN_DELAY_MS after the previous one. null when cancelled. */
  async function load(url: string): Promise<Loaded | null> {
    assertVisitable(url);
    if (loads > 0) {
      await ctx.sleep(MIN_DELAY_MS, signal);
      if (signal.aborted) return null;
    }
    if (signal.aborted) return null;
    loads++;
    const res = await page.goto(url, { timeoutMs: NAV_TIMEOUT_MS });
    if (signal.aborted) return null;
    return { html: await page.content(), status: res.status, finalUrl: res.url };
  }

  /** A refusal: HTTP 401/403/429, a redirect to a sign-in page or to another site. */
  function refused(r: Loaded): boolean {
    if (r.status === 401 || r.status === 403 || r.status === 429) return true;
    try {
      const f = new URL(r.finalUrl);
      return f.protocol !== 'https:' || !HOSTS.has(f.hostname) || REFUSED_PATH.test(f.pathname);
    } catch {
      return true;
    }
  }

  const done = new Set<string>();
  let detailFailed = false; // after one network failure on a detail page, no more detail pages
  let details = 0;
  let count = 0;

  for (let p = 1; p <= MAX_LIST_PAGES; p++) {
    if (signal.aborted) return { kind: 'done', count };
    if (count >= cap) return { kind: 'done', count };
    const res = await load(buildListUrl(p));
    if (!res) return { kind: 'done', count };
    if (refused(res)) return { kind: 'error', reason: 'blocked' };
    if (res.status !== null && res.status >= 400) {
      // A challenge or WAF page can come with any 4xx/5xx: a block signal wins.
      if (looksBlocked(res.html)) return { kind: 'error', reason: 'blocked' };
      // Any other HTTP error is never a silent "done".
      return { kind: 'error', reason: 'changed' };
    }
    const cards = parseCodeurList(res.html, ctx.now());
    if (cards.length === 0) {
      if (looksBlocked(res.html)) return { kind: 'error', reason: 'blocked' };
      // Page 1 of the public list is never empty: nothing recognisable means the layout changed.
      if (p === 1 && res.html.trim().length > 0) return { kind: 'error', reason: 'changed' };
      return { kind: 'done', count };
    }

    for (const card of cards) {
      if (count >= cap) break;
      if (signal.aborted) return { kind: 'done', count };
      if (done.has(card.id)) continue;
      done.add(card.id);
      if (!matchesKeywords(card, keywords)) continue;
      const listing = card;
      if (!detailFailed && details < MAX_DETAIL_PAGES && Date.now() - ctx.startedAt < ctx.detailBudgetMs) {
        let detailPage: Loaded | null = null;
        try {
          details++;
          detailPage = await load(card.url!);
        } catch {
          if (signal.aborted) return { kind: 'done', count };
          detailPage = null; // a failed detail page is not fatal: the card is still sent
          detailFailed = true;
        }
        if (signal.aborted) return { kind: 'done', count };
        if (detailPage) {
          if (refused(detailPage)) return { kind: 'error', reason: 'blocked' };
          const d = parseCodeurDetail(detailPage.html);
          if (d.description === '' && looksBlocked(detailPage.html)) return { kind: 'error', reason: 'blocked' };
          if (d.description !== '') listing.description = d.description;
          if (d.postedAt) listing.postedAt = d.postedAt;
        }
      }
      emit({ type: 'listing', listing });
      count++;
    }
  }
  return { kind: 'done', count };
}

export const runCodeur: SourceRunner = createCodeurRunner();
