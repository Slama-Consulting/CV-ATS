// Search profile, kept only in this browser's localStorage. Guarded access and
// validation of everything read back, like src/ui/history.ts.
import { DEFAULT_SOURCES, MAX_CUSTOM_SOURCES } from './sources';
import type { RemoteScale, SearchProfile } from './types';

export const PROFILE_KEY = 'cvpanel.search.profile';
const MAX_TITLES = 10;
const MAX_TITLE_CHARS = 80;
const MAX_ZONE_CHARS = 80;
/** Every source the UI can offer: the whole catalogue plus the custom sites cap. */
export const MAX_PROFILE_SOURCES = DEFAULT_SOURCES.length + MAX_CUSTOM_SOURCES;

type Store = () => Storage | undefined;

export function defaultProfile(): SearchProfile {
  return {
    titles: ['Développeur Android', 'Tech Lead Android', 'Android Automotive'],
    contract: 'freelance',
    minDailyRate: 400,
    remoteScale: { full: 5, occasional: 4.5, days1to2: 4, partialUnknown: 3.5, days3: 3, days4plus: 1 },
    zone: 'France',
    sourceIds: [],
    maxPerSource: 50,
    maxReports: 10,
    weights: { fit: 0.4, remote: 0.4, rate: 0.2 },
  };
}

function num(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fallback;
}

function strings(v: unknown, maxItems: number, maxChars: number): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim().slice(0, maxChars))
    .filter(Boolean)
    .slice(0, maxItems);
}

export function validateProfile(raw: unknown): SearchProfile {
  const d = defaultProfile();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  const scaleIn = (r.remoteScale && typeof r.remoteScale === 'object' ? r.remoteScale : {}) as Record<string, unknown>;
  const remoteScale = {} as RemoteScale;
  for (const k of Object.keys(d.remoteScale) as (keyof RemoteScale)[]) remoteScale[k] = num(scaleIn[k], 0, 5, d.remoteScale[k]);
  const w = (r.weights && typeof r.weights === 'object' ? r.weights : {}) as Record<string, unknown>;
  const weights = {
    fit: num(w.fit, 0, 1, d.weights.fit),
    remote: num(w.remote, 0, 1, d.weights.remote),
    rate: num(w.rate, 0, 1, d.weights.rate),
  };
  const titles = strings(r.titles, MAX_TITLES, MAX_TITLE_CHARS) ?? [];
  // An empty zone is a choice (no zone filter); only a missing or invalid one takes the default.
  const zone = typeof r.zone === 'string' ? r.zone.trim().slice(0, MAX_ZONE_CHARS) : d.zone;
  const ids = strings(r.sourceIds, Number.MAX_SAFE_INTEGER, 40);
  return {
    titles: titles.length > 0 ? titles : d.titles,
    contract: r.contract === 'cdi' || r.contract === 'any' || r.contract === 'freelance' ? r.contract : d.contract,
    minDailyRate: num(r.minDailyRate, 0, 10_000, d.minDailyRate),
    remoteScale,
    zone,
    sourceIds: ids ? [...new Set(ids)].slice(0, MAX_PROFILE_SOURCES) : d.sourceIds,
    maxPerSource: Math.round(num(r.maxPerSource, 1, 200, d.maxPerSource)),
    maxReports: Math.round(num(r.maxReports, 0, 50, d.maxReports)),
    weights: weights.fit + weights.remote + weights.rate > 0 ? weights : d.weights,
  };
}

export function loadProfile(storage: Store): SearchProfile {
  try {
    const raw = storage()?.getItem(PROFILE_KEY);
    if (!raw) return defaultProfile();
    return validateProfile(JSON.parse(raw));
  } catch {
    return defaultProfile();
  }
}

export function saveProfile(storage: Store, p: SearchProfile): void {
  try {
    storage()?.setItem(PROFILE_KEY, JSON.stringify(validateProfile(p)));
  } catch {
    // Quota or blocked storage: the profile is simply not kept.
  }
}
