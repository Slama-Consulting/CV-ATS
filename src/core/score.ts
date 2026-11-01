export interface ScoreResult {
  total: number;
  kind: 'partial' | 'full';
  parts: { ats: number; keywords: number; reviewers?: number };
}

const ATS_MAX = 30;
const KW_MAX = 30;
const REVIEWERS_MAX = 40;

function clamp(n: number, max: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(max, Math.max(0, n));
}

export function computeScore(
  ats30: number,
  kw30: number,
  reviewers40?: number,
): ScoreResult {
  const ats = clamp(ats30, ATS_MAX);
  const keywords = clamp(kw30, KW_MAX);
  if (reviewers40 === undefined) {
    const total = Math.round(((ats + keywords) / (ATS_MAX + KW_MAX)) * 100);
    return { total, kind: 'partial', parts: { ats, keywords } };
  }
  const reviewers = clamp(reviewers40, REVIEWERS_MAX);
  return {
    total: Math.round(ats + keywords + reviewers),
    kind: 'full',
    parts: { ats, keywords, reviewers },
  };
}
