// Pure scoring rules for job listings: no DOM, no network.
import { compareKeywords } from '../core/keywords';
import type { Decision, Listing, RemoteScale, RuleScore, SearchProfile } from './types';

const CAP_SCORE = 2.4;
const UNKNOWN_REMOTE = 3.5;

export function remoteTier(l: Listing): keyof RemoteScale | 'unknown' {
  switch (l.remote) {
    case 'full':
      return 'full';
    case 'none':
      return 'days4plus';
    case 'partial': {
      if (l.occasional) return 'occasional';
      const d = l.onSiteDaysPerWeek;
      if (d === undefined || !Number.isFinite(d)) return 'partialUnknown';
      if (d <= 2) return 'days1to2';
      if (d < 4) return 'days3';
      return 'days4plus';
    }
    default:
      return 'unknown';
  }
}

function decide(score: number): Decision {
  if (score >= 4.0) return 'apply';
  if (score >= 3.5) return 'consider';
  if (score >= 3.0) return 'research';
  return 'pass';
}

export function scoreListing(l: Listing, cvText: string, p: SearchProfile): RuleScore {
  const reasons: string[] = [];
  const coverage = compareKeywords({ text: l.description, title: l.title, lang: l.lang }, cvText).coverage;
  const fit = 1 + 4 * Math.min(1, Math.max(0, coverage));

  const tier = remoteTier(l);
  let remote = UNKNOWN_REMOTE;
  if (tier === 'unknown') reasons.push('search.reason.remoteUnknown');
  else remote = p.remoteScale[tier];

  let cap: RuleScore['cap'];
  const salaried =
    p.contract === 'freelance' && (l.rate?.unit === 'year' || l.contract === 'cdi' || l.contract === 'cdd');
  let rate = 3;
  if (salaried || l.rate?.unit === 'year') {
    // A yearly figure is never compared to the daily floor.
    if (salaried) cap = 'salaried';
  } else {
    const r = l.rate;
    const lo = r?.min ?? r?.max;
    const hi = r?.max ?? r?.min;
    if (lo === undefined || hi === undefined) {
      reasons.push('search.reason.rateUnknown');
    } else if (hi < p.minDailyRate) {
      rate = 1;
      cap = 'rate_below_floor';
    } else if (lo >= 1.2 * p.minDailyRate) rate = 5;
    else if (lo >= p.minDailyRate) rate = 4;
  }
  if (!cap && l.remote === 'none') cap = 'no_remote';

  const w = p.weights;
  const total = w.fit + w.remote + w.rate;
  let raw = total > 0 ? (w.fit * fit + w.remote * remote + w.rate * rate) / total : 0;
  if (cap) {
    raw = Math.min(raw, CAP_SCORE);
    reasons.push(
      cap === 'salaried' ? 'search.reason.capSalaried' : cap === 'no_remote' ? 'search.reason.capNoRemote' : 'search.reason.capRateBelowFloor',
    );
  }
  const score = Math.round((raw + 1e-9) * 10) / 10;
  return { score, decision: decide(score), parts: { fit, remote, rate }, cap, reasons: [...new Set(reasons)] };
}

// Only unambiguous tracking params: ref/source/id-like params can identify the job on some boards.
const TRACKING = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$)/i;

function urlKey(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    u.hash = '';
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${path}${u.search}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function titleKey(l: Listing): string | undefined {
  return l.company && norm(l.company) ? `${norm(l.title)}|${norm(l.company)}` : undefined;
}

export function dedupe(list: Listing[]): Listing[] {
  const kept: Listing[] = [];
  const byUrl = new Map<string, number>();
  const byTitle = new Map<string, number>();
  for (const l of list) {
    const uk = urlKey(l.url);
    const tk = titleKey(l);
    const idx = (uk !== undefined ? byUrl.get(uk) : undefined) ?? (tk !== undefined ? byTitle.get(tk) : undefined);
    if (idx === undefined) {
      kept.push(l);
      const i = kept.length - 1;
      if (uk !== undefined) byUrl.set(uk, i);
      if (tk !== undefined) byTitle.set(tk, i);
    } else {
      if (l.description.length > kept[idx].description.length) kept[idx] = l;
      if (uk !== undefined) byUrl.set(uk, idx);
      if (tk !== undefined) byTitle.set(tk, idx);
    }
  }
  return kept;
}
