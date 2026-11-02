// Free-Work reader (decision of Walid, 2026-11-01, ruling R7: personal use, his own
// computer, the risk of the site's terms (art. 7) is his). Free-Work only.
//
// What this file does NOT do, on purpose, and must never do: hide that it is a robot,
// get around a block, retry after a refusal, solve a verification, log in, or visit
// /login, /logout or /fw-deals. A block ends the reading of the source immediately.

import type { EngineEvent, SearchRequest } from '../../../src/search/protocol';
import type { Contract, Listing, RemoteMode } from '../../../src/search/types';
import { openBrowser, type BrowserLike, type PageLike } from '../browser';
import type { SourceRunner } from '../server';
import { closest, findAll, findFirst, hasClass, parseHtml, squash, squashLines, textOf, type El } from './html';

/** Same id as the catalogue entry of the site (src/search/sources.ts): the site sends this one. */
export const FREEWORK_SOURCE_ID = 'free-work';
/** Verbatim copy of the catalogue template; a test checks the two stay identical. */
export const FREEWORK_URL_TEMPLATE = 'https://www.free-work.com/fr/tech-it/jobs?query={mots}&contracts=contractor';

export const MAX_LISTINGS_PER_RUN = 50;
export const MAX_LIST_PAGES = 3;
export const MIN_DELAY_MS = 1000;
export const SOURCE_TIMEOUT_MS = 90_000;
/** After this long, detail pages are no longer opened (the cards are still sent). */
export const DETAIL_BUDGET_MS = 60_000;
const NAV_TIMEOUT_MS = 30_000;

const HOSTS = new Set(['www.free-work.com', 'free-work.com']);
const FORBIDDEN_PATH = /(^|\/)(login|logout|fw-deals)(\/|$)/i;

// Caps mirror cleanListing() in server.ts.
const MAX_ID = 200;
const MAX_TITLE = 200;
const MAX_NAME = 120;
const MAX_URL = 500;
const MAX_DESC = 6000;

// ---------------------------------------------------------------- parsing helpers

export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** A listing url: https, free-work.com only, never a forbidden path. Otherwise undefined. */
function safeUrl(href: string | undefined, base = 'https://www.free-work.com'): string | undefined {
  if (!href) return undefined;
  let u: URL;
  try {
    u = new URL(href.trim(), base);
  } catch {
    return undefined;
  }
  if (u.protocol !== 'https:' || !HOSTS.has(u.hostname) || u.port !== '' || u.username !== '' || u.password !== '') return undefined;
  if (FORBIDDEN_PATH.test(u.pathname)) return undefined;
  const out = u.origin + u.pathname;
  return out.length <= MAX_URL ? out : undefined;
}

function parseRate(text: string): Listing['rate'] | undefined {
  const t = fold(text).replace(/(\d)\s(?=\d{3}\b)/g, '$1');
  const day = /(€|eur)\s*[⁄/]\s*j/.test(t);
  const year = /(€|eur)\s*[⁄/]\s*an/.test(t);
  if (day === year) return undefined;
  const amount = t.slice(0, t.indexOf('€') >= 0 ? t.indexOf('€') : t.indexOf('eur'));
  const nums = [...amount.matchAll(/(\d+(?:[.,]\d+)?)\s*(k)?/g)].map((m) => ({ v: parseFloat(m[1]!.replace(',', '.')), k: m[2] === 'k' }));
  if (nums.length < 1 || nums.length > 2) return undefined;
  const anyK = nums.some((n) => n.k);
  const values = nums.map((n) => (n.k || (anyK && year && n.v < 1000) ? n.v * 1000 : n.v));
  if (!values.every((v) => Number.isFinite(v) && v > 0)) return undefined;
  const min = Math.min(...values);
  const max = Math.max(...values);
  return { min, max, unit: day ? 'day' : 'year', currency: 'EUR' };
}

function mapContract(tags: string[]): Contract {
  if (tags.length === 0) return 'unknown';
  const f = tags.map(fold);
  if (f.some((t) => t.includes('freelance'))) return 'freelance';
  if (f.some((t) => /\bcdi\b/.test(t))) return 'cdi';
  if (f.some((t) => /\bcdd\b/.test(t))) return 'cdd';
  return 'other';
}

function mapRemote(value: string | undefined): RemoteMode {
  if (!value) return 'unknown';
  const f = fold(value);
  if (/\b(pas de|aucun|sans)\b.*teletravail|teletravail.*\b(impossible|non)\b|sur site uniquement/.test(f)) return 'none';
  if (/100\s*%|\b(complet|total|full)\b|teletravail integral/.test(f)) return 'full';
  if (/partiel|hybride/.test(f)) return 'partial';
  return 'unknown';
}

function isoDate(text: string): string | undefined {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) return undefined;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return undefined;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function cardFields(card: El): Map<string, string> {
  const out = new Map<string, string>();
  const side = findFirst(card, (e) => e.tag === 'a' && hasClass(e, 'bg-gray-50'));
  if (!side) return out;
  for (const row of findAll(side, (e) => e.tag === 'div' && hasClass(e, 'flex-none'))) {
    const spans = row.children.filter((c): c is El => typeof c !== 'string' && c.tag === 'span');
    if (spans.length < 2) continue;
    const label = fold(squash(textOf(spans[0]!)));
    const value = squash(textOf(spans[1]!));
    if (label && value && !out.has(label)) out.set(label, value);
  }
  return out;
}

// ---------------------------------------------------------------- pure parsers

/** The cards of a Free-Work results page. Pure: no network, no side effect, never throws. */
export function parseFreeWorkList(html: string): Listing[] {
  let root: El;
  try {
    root = parseHtml(html);
  } catch {
    return [];
  }
  const out: Listing[] = [];
  const seen = new Set<string>();
  for (const h2 of findAll(root, (e) => e.tag === 'h2')) {
    const a = findFirst(h2, (e) => e.tag === 'a' && (e.attrs.href ?? '').includes('/job-mission/'));
    if (!a) continue;
    const card = closest(h2, (e) => hasClass(e, 'cursor-pointer'));
    if (!card) continue;
    const url = safeUrl(a.attrs.href);
    if (!url || !url.includes('/job-mission/')) continue;
    const title = squash(textOf(a)).slice(0, MAX_TITLE);
    if (!title) continue;
    const id = ('freework:' + new URL(url).pathname.split('/job-mission/')[1]!).slice(0, MAX_ID);
    if (seen.has(id)) continue;
    seen.add(id);

    const tags = findAll(card, (e) => e.tag === 'span' && (hasClass(e, 'bg-contractor') || hasClass(e, 'bg-worker'))).map((e) => squash(textOf(e)));
    const fields = cardFields(card);
    const contract = mapContract(tags);
    const via = findFirst(card, (e) => e.tag === 'div' && hasClass(e, 'font-bold'));
    const viaText = via ? squash(textOf(via)).slice(0, MAX_NAME) : '';
    const desc = findFirst(card, (e) => hasClass(e, 'line-clamp-4'));
    const descText = (desc ? squash(textOf(desc)) : '').slice(0, MAX_DESC) || title;
    const time = findFirst(card, (e) => e.tag === 'time');
    const postedAt = time ? isoDate(squash(textOf(time))) : undefined;
    const tjm = fields.get('tjm');
    const salary = fields.get('salaire');
    // A freelance search wants the day rate; a salaried contract wants the yearly salary.
    const order = contract === 'freelance' ? [tjm, salary] : [salary, tjm];
    let rate: Listing['rate'] | undefined;
    for (const t of order) {
      if (rate || !t) continue;
      rate = parseRate(t);
    }
    const location = fields.get('lieu')?.slice(0, MAX_NAME);

    const l: Listing = { id, sourceId: FREEWORK_SOURCE_ID, title } as Listing;
    // `company` stays undefined: the name on the card is the staffing company, i.e. the intermediary.
    if (viaText) l.via = viaText;
    l.url = url;
    l.contract = contract;
    l.remote = mapRemote(fields.get('teletravail'));
    if (rate) l.rate = rate;
    if (location) l.location = location;
    if (postedAt) l.postedAt = postedAt;
    l.description = descText;
    l.lang = 'fr';
    out.push(l);
  }
  return out;
}

export interface FreeWorkDetail {
  description: string;
  onSiteDaysPerWeek?: number;
  occasional?: boolean;
}

const SITE_WORDS = '(?:sur site|sur place|presentiel|au bureau|chez le client|dans nos locaux)';

/** The full description of an offer page, and the on-site presence when the text says it. Pure. */
export function parseFreeWorkDetail(html: string): FreeWorkDetail {
  let root: El;
  try {
    root = parseHtml(html);
  } catch {
    return { description: '' };
  }
  // The page prints the description twice; the first block is the offer itself.
  const block = findFirst(root, (e) => hasClass(e, 'html-renderer'));
  const description = block ? squashLines(textOf(block, true)).slice(0, MAX_DESC) : '';
  const out: FreeWorkDetail = { description };
  const f = fold(description);
  const re = new RegExp(`(?<!\\d)(\\d{1,2})(?!\\d)\\s*(?:jours?|j)\\s*(?:par semaine\\s*|/\\s*semaine\\s*)?(?:de presence\\s*)?${SITE_WORDS}`, 'g');
  for (const m of f.matchAll(re)) {
    const n = Number(m[1]);
    if (n >= 1 && n <= 5) {
      out.onSiteDaysPerWeek = n;
      break;
    }
  }
  if (/deplacements?\s+(?:ponctuels?|occasionnels?|rares?|exceptionnels?)|(?:ponctuellement|occasionnellement)\s+(?:sur site|sur place)|presence\s+(?:ponctuelle|occasionnelle)/.test(f)) {
    out.occasional = true;
  }
  return out;
}

/** Every page the engine loads goes through here: https, free-work.com, never login/logout/fw-deals. */
export function assertVisitable(url: string): void {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error('Adresse refusée');
  }
  if (u.protocol !== 'https:' || !HOSTS.has(u.hostname) || FORBIDDEN_PATH.test(u.pathname)) throw new Error('Adresse refusée');
}

// ---------------------------------------------------------------- block detection

const BLOCK_PATTERNS =
  /captcha|verifiez que vous|je ne suis pas un robot|not a robot|verify you are|are you a robot|trafic inhabituel|unusual traffic|access denied|acces refuse|just a moment|attention required|checking your browser|datadome|ddos|pardon our interruption|verification de securite|security check|bot detection/;

/**
 * Whether a page that holds no offer is a verification or login page. Only called when
 * no card was found: the word "captcha" inside a real offer must never count as a block.
 */
export function looksBlocked(html: string): boolean {
  let root: El;
  try {
    root = parseHtml(html);
  } catch {
    return false;
  }
  if (findFirst(root, (e) => e.tag === 'input' && fold(e.attrs.type ?? '') === 'password')) return true;
  if (findFirst(root, (e) => e.tag === 'form' && FORBIDDEN_PATH.test((e.attrs.action ?? '').split('?')[0]!))) return true;
  const title = findFirst(root, (e) => e.tag === 'title');
  const text = fold(squash((title ? textOf(title) : '') + ' ' + textOf(root))).slice(0, 20_000);
  return BLOCK_PATTERNS.test(text);
}

const NO_RESULTS = /aucune (?:mission|offre|annonce)|aucun resultat|(?<![\d.,])0 (?:mission|offre|resultat)/;

/**
 * The "no result" phrase only counts inside the results area (<main>: its headings and
 * paragraphs), never in a footer or a banner ("aucune offre ne vous convient ? ...").
 * The real empty-results page has not been observed live (see SOURCES.md).
 */
export function saysNoResults(html: string): boolean {
  try {
    const main = findFirst(parseHtml(html), (e) => e.tag === 'main');
    if (!main) return false;
    const parts = findAll(main, (e) => e.tag === 'h1' || e.tag === 'h2' || e.tag === 'h3' || e.tag === 'p').map((e) => textOf(e));
    return NO_RESULTS.test(fold(squash(parts.join(' '))).slice(0, 20_000));
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- search address

/** Same encoding rules as buildSearchUrl in src/search/sources.ts, for the same template. */
export function buildListUrl(titles: string[], pageNo: number): string | undefined {
  const joined = titles
    .map((k) => k.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
  let q: string;
  try {
    q = encodeURIComponent(joined);
  } catch {
    return undefined;
  }
  // The site's own pagination link puts the page first: jobs?page=2&query=...
  const template = pageNo > 1 ? FREEWORK_URL_TEMPLATE.replace('?', `?page=${pageNo}&`) : FREEWORK_URL_TEMPLATE;
  return template.split('{mots}').join(q);
}

// ---------------------------------------------------------------- title filter

const GENERIC = new Set(['developer', 'developpeur', 'developpeuse', 'engineer', 'ingenieur', 'lead', 'senior', 'junior', 'expert', 'consultant', 'manager', 'chef', 'projet', 'tech', 'mobile', 'h/f', 'f/h']);

function tokens(s: string): string[] {
  return fold(s)
    .split(/[^\p{L}\p{N}+#]+/u)
    .filter((t) => t.length >= 3);
}

/** Keywords of the requested titles; generic words alone do not count. */
export function keywordsOf(titles: string[]): string[] {
  const all = titles.flatMap(tokens);
  const specific = all.filter((t) => !GENERIC.has(t));
  return [...new Set(specific.length > 0 ? specific : all)];
}

// ---------------------------------------------------------------- runner

/** A short French message for the failures a user can fix; the raw message otherwise (first line, capped). */
export function describeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/Executable doesn't exist|browserType\.launch|playwright install|Failed to launch/i.test(raw)) {
    return "Chromium n'est pas installé : npx playwright install chromium";
  }
  return raw.split('\n')[0]!.slice(0, 300);
}

export interface FreeWorkDeps {
  /** Where the real error message of a failed run is written. Default: console.error. */
  log?: (message: string) => void;
  openBrowser?: () => Promise<BrowserLike>;
  /** Waits `ms`, or returns early when `signal` aborts. Replaced by a recorder in tests. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  timeoutMs?: number;
  detailBudgetMs?: number;
}

export function realSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done(): void {
      clearTimeout(t);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
}

type Outcome = { kind: 'done'; count: number } | { kind: 'error'; reason: 'blocked' | 'changed' };

export function createFreeWorkRunner(deps: FreeWorkDeps = {}): SourceRunner {
  const open = deps.openBrowser ?? openBrowser;
  const sleep = deps.sleep ?? realSleep;
  const timeoutMs = deps.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const detailBudgetMs = deps.detailBudgetMs ?? DETAIL_BUDGET_MS;
  const log = deps.log ?? ((m: string) => console.error(m));

  return async (id: string, req: SearchRequest, emit: (e: EngineEvent) => void, signal: AbortSignal): Promise<void> => {
    if (id !== FREEWORK_SOURCE_ID) throw new Error(`Source non prise en charge : ${id}`);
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
      safeEmit({ type: 'source_started', sourceId: FREEWORK_SOURCE_ID });

      const opening = open();
      const first = await Promise.race([opening, aborted]);
      if (first === 'aborted') {
        void opening.then((b) => b.close()).catch(() => {});
      } else {
        browser = first;
        const body = readAll(browser, req, safeEmit, ctl.signal, { sleep, startedAt, detailBudgetMs });
        const result = await Promise.race([
          body.catch((err: unknown) => {
            if (ctl.signal.aborted) return 'aborted' as const;
            throw err;
          }),
          aborted,
        ]);
        if (result !== 'aborted' && !ctl.signal.aborted) {
          if (result.kind === 'done') safeEmit({ type: 'source_done', sourceId: FREEWORK_SOURCE_ID, count: result.count });
          else safeEmit({ type: 'source_error', sourceId: FREEWORK_SOURCE_ID, reason: result.reason });
        }
      }
      if (ctl.signal.aborted && timedOut && !signal.aborted) {
        safeEmit({ type: 'source_error', sourceId: FREEWORK_SOURCE_ID, reason: 'timeout' });
      }
    } catch (err) {
      if (!signal.aborted) log(`Free-Work : ${describeError(err)}`);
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
  startedAt: number;
  detailBudgetMs: number;
}

interface Loaded {
  html: string;
  status: number | null;
  finalUrl: string;
}

async function readAll(
  browser: BrowserLike,
  req: SearchRequest,
  emit: (e: EngineEvent) => void,
  signal: AbortSignal,
  ctx: Ctx,
): Promise<Outcome> {
  const cap = Math.max(0, Math.min(MAX_LISTINGS_PER_RUN, Math.floor(req.maxPerSource)));
  const titles = [...new Set(req.titles.map((t) => t.trim()).filter(Boolean))].slice(0, MAX_LIST_PAGES);
  if (titles.length === 0 || cap === 0) return { kind: 'done', count: 0 };
  const pagesPerTitle = Math.max(1, Math.floor(MAX_LIST_PAGES / titles.length));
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

  /** A refusal: HTTP 401/403/429, a redirect to a login page or to another site. */
  function refused(r: Loaded): boolean {
    if (r.status === 401 || r.status === 403 || r.status === 429) return true;
    try {
      const f = new URL(r.finalUrl);
      return f.protocol !== 'https:' || !HOSTS.has(f.hostname) || FORBIDDEN_PATH.test(f.pathname);
    } catch {
      return true;
    }
  }

  const done = new Set<string>();
  let detailFailed = false; // after one network failure on a detail page, no more detail pages
  const finished = new Set<number>(); // title indexes whose results are over
  let count = 0;

  for (let p = 1; p <= pagesPerTitle; p++) {
    for (let t = 0; t < titles.length; t++) {
      if (signal.aborted) return { kind: 'done', count };
      if (count >= cap) return { kind: 'done', count };
      if (finished.has(t)) continue;
      const url = buildListUrl([titles[t]!], p);
      if (!url) {
        finished.add(t);
        continue;
      }
      const res = await load(url);
      if (!res) return { kind: 'done', count };
      if (refused(res)) return { kind: 'error', reason: 'blocked' };
      if (res.status !== null && res.status >= 400) {
        // A challenge or WAF page can come with any 4xx/5xx: a block signal wins.
        if (looksBlocked(res.html)) return { kind: 'error', reason: 'blocked' };
        // Any other HTTP error is never a silent "done".
        return { kind: 'error', reason: 'changed' };
      }
      const cards = parseFreeWorkList(res.html);
      if (cards.length === 0) {
        if (looksBlocked(res.html)) return { kind: 'error', reason: 'blocked' };
        if (p === 1 && !saysNoResults(res.html) && res.html.trim().length > 0) return { kind: 'error', reason: 'changed' };
        finished.add(t);
        continue;
      }

      for (const card of cards) {
        if (count >= cap) break;
        if (signal.aborted) return { kind: 'done', count };
        if (done.has(card.id)) continue;
        done.add(card.id);
        const listing = card;
        const wanted = keywords.some((k) => fold(card.title).includes(k));
        if (wanted && !detailFailed && Date.now() - ctx.startedAt < ctx.detailBudgetMs) {
          let detailPage: Loaded | null = null;
          try {
            detailPage = await load(card.url!);
          } catch {
            if (signal.aborted) return { kind: 'done', count };
            detailPage = null; // a failed detail page is not fatal: the card is still sent
            detailFailed = true;
          }
          if (signal.aborted) return { kind: 'done', count };
          if (detailPage) {
            if (refused(detailPage)) return { kind: 'error', reason: 'blocked' };
            const d = parseFreeWorkDetail(detailPage.html);
            if (d.description === '' && looksBlocked(detailPage.html)) return { kind: 'error', reason: 'blocked' };
            if (d.description !== '') listing.description = d.description;
            if (d.onSiteDaysPerWeek !== undefined) listing.onSiteDaysPerWeek = d.onSiteDaysPerWeek;
            if (d.occasional !== undefined) listing.occasional = d.occasional;
          }
        }
        emit({ type: 'listing', listing });
        count++;
      }
    }
  }
  return { kind: 'done', count };
}

export const runFreeWork: SourceRunner = createFreeWorkRunner();
