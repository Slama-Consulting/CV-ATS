// NOT WIRED in lot 1 (ruling R12): nothing in the app calls saveSearch or loadSearches, so no
// search run is ever written to the browser. Kept, with its tests, for lot 2 (saved searches
// with a screen to read and delete them, tied to the history toggle and "Clear all").
// Saved searches, kept only in this browser's localStorage. Guarded access and
// validation of everything read back, like src/ui/history.ts.
import type { Lang } from '../types';
import { validateProfile } from './profile';
import type { Contract, Decision, Listing, RemoteMode, ScoredListing, SearchProfile } from './types';

export const RUNS_KEY = 'cvpanel.search.runs';
export const MAX_SEARCHES = 10;
export const MAX_LISTINGS = 200;
const MAX_DESC_CHARS = 1500;
const MAX_REPORT_CHARS = 8000;

export interface SavedSearch {
  id: string;
  /** Epoch milliseconds. */
  at: number;
  profile: SearchProfile;
  listings: ScoredListing[];
}

type Store = () => Storage | undefined;

const CONTRACTS: Contract[] = ['freelance', 'cdi', 'cdd', 'other', 'unknown'];
const REMOTES: RemoteMode[] = ['full', 'partial', 'none', 'unknown'];
const DECISIONS: Decision[] = ['apply', 'consider', 'research', 'pass'];
const CAPS = ['rate_below_floor', 'no_remote', 'salaried'] as const;

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}
function optStr(v: unknown, max: number): string | undefined {
  const s = str(v, max);
  return s || undefined;
}
function fin(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function listing(v: unknown): Listing | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const l = v as Record<string, unknown>;
  const id = str(l.id, 200);
  const sourceId = str(l.sourceId, 40);
  const title = str(l.title, 200);
  if (!id || !sourceId || !title) return undefined;
  const out: Listing = {
    id,
    sourceId,
    title,
    contract: CONTRACTS.includes(l.contract as Contract) ? (l.contract as Contract) : 'unknown',
    remote: REMOTES.includes(l.remote as RemoteMode) ? (l.remote as RemoteMode) : 'unknown',
    description: str(l.description, MAX_DESC_CHARS),
    lang: (l.lang === 'en' ? 'en' : 'fr') as Lang,
  };
  const company = optStr(l.company, 120);
  if (company) out.company = company;
  const via = optStr(l.via, 120);
  if (via) out.via = via;
  const url = optStr(l.url, 500);
  if (url) out.url = url;
  const location = optStr(l.location, 120);
  if (location) out.location = location;
  const postedAt = optStr(l.postedAt, 40);
  if (postedAt) out.postedAt = postedAt;
  const days = fin(l.onSiteDaysPerWeek);
  if (days !== undefined) out.onSiteDaysPerWeek = days;
  if (l.occasional === true) out.occasional = true;
  if (l.rate && typeof l.rate === 'object') {
    const r = l.rate as Record<string, unknown>;
    const rate: NonNullable<Listing['rate']> = {
      unit: r.unit === 'year' ? 'year' : 'day',
      currency: str(r.currency, 8) || 'EUR',
    };
    const min = fin(r.min);
    const max = fin(r.max);
    if (min !== undefined) rate.min = min;
    if (max !== undefined) rate.max = max;
    out.rate = rate;
  }
  return out;
}

function scored(v: unknown): ScoredListing | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const s = v as Record<string, unknown>;
  const l = listing(s.listing);
  const r = s.rule && typeof s.rule === 'object' ? (s.rule as Record<string, unknown>) : undefined;
  if (!l || !r) return undefined;
  const score = fin(r.score);
  if (score === undefined || !DECISIONS.includes(r.decision as Decision)) return undefined;
  const p = (r.parts && typeof r.parts === 'object' ? r.parts : {}) as Record<string, unknown>;
  const out: ScoredListing = {
    listing: l,
    rule: {
      score,
      decision: r.decision as Decision,
      parts: { fit: fin(p.fit) ?? 0, remote: fin(p.remote) ?? 0, rate: fin(p.rate) ?? 0 },
      reasons: (Array.isArray(r.reasons) ? r.reasons : [])
        .filter((x): x is string => typeof x === 'string')
        .slice(0, 12)
        .map((x) => x.slice(0, 80)),
    },
  };
  const cap = CAPS.find((c) => c === r.cap);
  if (cap) out.rule.cap = cap;
  const report = optStr(s.report, MAX_REPORT_CHARS);
  if (report) out.report = report;
  return out;
}

function search(v: unknown): SavedSearch | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const e = v as Record<string, unknown>;
  const id = str(e.id, 64);
  if (!id || typeof e.at !== 'number' || !Number.isFinite(e.at)) return undefined;
  return {
    id,
    at: e.at,
    profile: validateProfile(e.profile),
    listings: (Array.isArray(e.listings) ? e.listings : [])
      .map(scored)
      .filter((x): x is ScoredListing => !!x)
      .slice(0, MAX_LISTINGS),
  };
}

export function loadSearches(storage: Store): SavedSearch[] {
  try {
    const raw = storage()?.getItem(RUNS_KEY);
    if (!raw) return [];
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.map(search).filter((e): e is SavedSearch => !!e).slice(0, MAX_SEARCHES);
  } catch {
    return [];
  }
}

/** Newest first, capped at MAX_SEARCHES. */
export function saveSearch(storage: Store, s: SavedSearch): void {
  try {
    const st = storage();
    if (!st) return;
    const clean = search(s);
    if (!clean) return;
    const next = [clean, ...loadSearches(storage).filter((x) => x.id !== clean.id)].slice(0, MAX_SEARCHES);
    // Quota: drop the oldest entries until it fits, keeping at least the newest.
    for (;;) {
      try {
        st.setItem(RUNS_KEY, JSON.stringify(next));
        return;
      } catch {
        if (next.length <= 1) return;
        next.pop();
      }
    }
  } catch {
    // Quota or blocked storage: the search is simply not kept.
  }
}
