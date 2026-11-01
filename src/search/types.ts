import type { Lang } from '../types';

export type Contract = 'freelance' | 'cdi' | 'cdd' | 'other' | 'unknown';
export type RemoteMode = 'full' | 'partial' | 'none' | 'unknown';

export interface Listing {
  id: string;
  sourceId: string;
  title: string;
  company?: string;
  via?: string;
  url?: string;
  contract: Contract;
  remote: RemoteMode;
  onSiteDaysPerWeek?: number;
  occasional?: boolean;
  rate?: { min?: number; max?: number; unit: 'day' | 'year'; currency: string };
  location?: string;
  postedAt?: string;
  description: string;
  lang: Lang;
}

export type Decision = 'apply' | 'consider' | 'research' | 'pass';

export interface RemoteScale {
  full: number;
  occasional: number;
  days1to2: number;
  partialUnknown: number;
  days3: number;
  days4plus: number;
}

export interface SearchProfile {
  titles: string[];
  contract: 'freelance' | 'cdi' | 'any';
  minDailyRate: number;
  remoteScale: RemoteScale;
  zone: string;
  sourceIds: string[];
  maxPerSource: number;
  maxReports: number;
  weights: { fit: number; remote: number; rate: number };
}

export interface RuleScore {
  score: number;
  decision: Decision;
  parts: { fit: number; remote: number; rate: number };
  cap?: 'rate_below_floor' | 'no_remote' | 'salaried';
  /** i18n keys. */
  reasons: string[];
}

export interface ScoredListing {
  listing: Listing;
  rule: RuleScore;
  report?: string;
}
