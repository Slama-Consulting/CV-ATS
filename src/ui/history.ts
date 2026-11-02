// Run history, kept only in this browser's localStorage. Every access is guarded
// (private mode, blocked storage, quota) and everything read back is validated:
// storage can be edited by hand or hold an older format.
import type { ScoreResult } from '../core/score';
import type { Finding, Lang } from '../types';

export const HISTORY_KEY = 'cvpanel.history';
export const HISTORY_ON_KEY = 'cvpanel.historyOn';
export const MAX_ENTRIES = 20;
const MAX_FINDINGS = 10;
const MAX_LABELS = 30;
const MAX_CV_CHARS = 30_000;
const MAX_LABEL_CHARS = 120;

export interface HistoryEntry {
  id: string;
  /** Epoch milliseconds. */
  at: number;
  /** Offer title, or the first words of the posting. */
  offer: string;
  lang: Lang;
  hasKey: boolean;
  titleOnly: boolean;
  before: ScoreResult;
  score: ScoreResult;
  findings: Finding[];
  missingLabels: string[];
  /** The rewritten CV (Markdown); the original CV is never stored. */
  cv: string;
}

type Store = () => Storage | undefined;

function str(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

function score(v: unknown): ScoreResult | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const s = v as Partial<ScoreResult>;
  if (typeof s.total !== 'number' || !Number.isFinite(s.total)) return undefined;
  if (s.kind !== 'partial' && s.kind !== 'full') return undefined;
  const p = (s.parts ?? {}) as Partial<ScoreResult['parts']>;
  const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0);
  const parts: ScoreResult['parts'] = { ats: num(p.ats), keywords: num(p.keywords) };
  if (typeof p.reviewers === 'number' && Number.isFinite(p.reviewers)) parts.reviewers = p.reviewers;
  return { total: s.total, kind: s.kind, parts };
}

function finding(v: unknown): Finding | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const f = v as Partial<Finding>;
  const problem = str(f.problem, 600);
  if (!problem) return undefined;
  const sev = Number(f.severity);
  return {
    quote: str(f.quote, 300),
    problem,
    flaggedBy: Array.isArray(f.flaggedBy) ? f.flaggedBy.filter((x): x is string => typeof x === 'string').slice(0, 6).map((x) => x.slice(0, 40)) : [],
    severity: (sev >= 1 && sev <= 5 ? Math.round(sev) : 3) as Finding['severity'],
  };
}

function entry(v: unknown): HistoryEntry | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const e = v as Partial<HistoryEntry>;
  const before = score(e.before);
  const after = score(e.score);
  const id = str(e.id, 64);
  if (!before || !after || !id || typeof e.at !== 'number' || !Number.isFinite(e.at)) return undefined;
  return {
    id,
    at: e.at,
    offer: str(e.offer, MAX_LABEL_CHARS),
    lang: e.lang === 'en' ? 'en' : 'fr',
    hasKey: e.hasKey === true,
    titleOnly: e.titleOnly === true,
    before,
    score: after,
    findings: (Array.isArray(e.findings) ? e.findings : []).map(finding).filter((f): f is Finding => !!f).slice(0, MAX_FINDINGS),
    missingLabels: (Array.isArray(e.missingLabels) ? e.missingLabels : [])
      .filter((x): x is string => typeof x === 'string')
      .slice(0, MAX_LABELS)
      .map((x) => x.slice(0, 60)),
    cv: str(e.cv, MAX_CV_CHARS),
  };
}

export function loadHistory(storage: Store): HistoryEntry[] {
  try {
    const raw = storage()?.getItem(HISTORY_KEY);
    if (!raw) return [];
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.map(entry).filter((e): e is HistoryEntry => !!e).slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

function write(storage: Store, list: HistoryEntry[]): void {
  try {
    const s = storage();
    if (!s) return;
    if (list.length === 0) s.removeItem(HISTORY_KEY);
    else s.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch {
    // Quota or blocked storage: the history is simply not kept.
  }
}

/** Newest first, capped at MAX_ENTRIES. */
export function addEntry(storage: Store, e: HistoryEntry): HistoryEntry[] {
  const clean = entry(e);
  const list = loadHistory(storage);
  if (!clean) return list;
  const next = [clean, ...list.filter((x) => x.id !== clean.id)].slice(0, MAX_ENTRIES);
  write(storage, next);
  return next;
}

export function removeEntry(storage: Store, id: string): HistoryEntry[] {
  const next = loadHistory(storage).filter((x) => x.id !== id);
  write(storage, next);
  return next;
}

export function clearHistory(storage: Store): void {
  write(storage, []);
}

/** Every key of the "Find missions" tab (settings, added sites, and any older saved run). */
export const SEARCH_KEY_PREFIX = 'cvpanel.search.';
/** Written by earlier builds of lot 1; nothing writes or reads it any more. */
const LEGACY_RUNS_KEY = 'cvpanel.search.runs';

function searchKeys(s: Storage): string[] {
  const keys: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k !== null && k.startsWith(SEARCH_KEY_PREFIX)) keys.push(k);
  }
  return keys;
}

/** True when the browser holds search settings that "Clear all" would erase. */
export function hasSearchData(storage: Store): boolean {
  try {
    const s = storage();
    return s ? searchKeys(s).length > 0 : false;
  } catch {
    return false;
  }
}

/** "Clear all": the search settings and added sites go with the history. */
export function clearSearchData(storage: Store): void {
  try {
    const s = storage();
    if (!s) return;
    // Collected first: removing while iterating shifts the indexes.
    for (const k of searchKeys(s)) s.removeItem(k);
  } catch {
    // nothing to do
  }
}

/** On unless the user turned it off. */
export function historyEnabled(storage: Store): boolean {
  try {
    return storage()?.getItem(HISTORY_ON_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setHistoryEnabled(storage: Store, on: boolean): void {
  try {
    const s = storage();
    if (!s) return;
    if (on) s.removeItem(HISTORY_ON_KEY);
    else {
      s.setItem(HISTORY_ON_KEY, '0');
      // Turned off, nothing of a past search may stay behind (settings are not runs: they stay).
      s.removeItem(LEGACY_RUNS_KEY);
    }
  } catch {
    // nothing to do
  }
}

export function offerLabel(offer: { title?: string; text: string }): string {
  const raw = (offer.title ?? offer.text).replace(/\s+/g, ' ').trim();
  return raw.length > 80 ? `${raw.slice(0, 79)}…` : raw;
}
