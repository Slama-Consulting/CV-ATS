// A job-application dossier: the tailored CV and the cover letter, written in parallel.
import type { AiClient } from '../ai/client';
import { GUARD_MAX_ASKS, rewriteBudget, truncationRetryBudget } from '../ai/rewriter';
import { MAX_CV_CHARS, MAX_OFFER_CHARS } from '../ai/untrusted';
import type { Listing } from '../search/types';
import { AiError, type AiErrorKind, type ExtractedDoc, type Lang } from '../types';
import { MAX_CALLS as LETTER_MAX_CALLS, MAX_INPUT_CHARS as LETTER_INPUT_CHARS, writeLetter, type LetterInputs } from './letter';
import { tailorCv } from './tailor';

export interface Dossier {
  cv: string;
  letter: string;
  cvError?: AiErrorKind;
  letterError?: AiErrorKind;
}

function kindOf(reason: unknown): AiErrorKind {
  return reason instanceof AiError ? reason.kind : 'bad_response';
}

/**
 * One failure never loses the other result. A cancelled run rejects with the abort
 * reason: a cancellation is not an error kind and leaves no partial dossier.
 */
export async function buildDossier(
  client: AiClient,
  cv: ExtractedDoc,
  l: Listing,
  inputs: LetterInputs,
  outLang: Lang,
  signal?: AbortSignal,
): Promise<Dossier> {
  signal?.throwIfAborted();
  const [c, t] = await Promise.allSettled([
    tailorCv(client, cv, l, outLang, {}, signal),
    writeLetter(client, cv.text, l, inputs, outLang, signal),
  ]);
  signal?.throwIfAborted();
  const out: Dossier = { cv: '', letter: '' };
  if (c.status === 'fulfilled') out.cv = c.value;
  else out.cvError = kindOf(c.reason);
  if (t.status === 'fulfilled') out.letter = t.value;
  else out.letterError = kindOf(t.reason);
  return out;
}

const LETTER_TYPICAL_OUT_TOKENS = 700;
const PROMPT_OVERHEAD_CHARS = 3000;

function whole(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * Cost of `count` dossiers: per offer one tailored CV and one letter, each reading the capped CV
 * and the capped listing. `typical` is two normal calls (a CV about as long as the original, a
 * letter of about 700 tokens). `max` is the real ceiling: the CV rewrite asks the model up to
 * GUARD_MAX_ASKS times (no-invention retry), the letter up to its MAX_CALLS requests, and every
 * request may carry the 1.5x truncation budget. `cvChars` is the real CV length when known.
 * Zero for no offer.
 */
export function estimateDossierCostRangeEur(
  client: AiClient,
  count: number,
  cvChars: number = MAX_CV_CHARS,
): { typical: number; max: number } {
  const n = whole(count);
  if (n === 0) return { typical: 0, max: 0 };
  const cv = Number.isFinite(cvChars) && cvChars > 0 ? Math.min(Math.floor(cvChars), MAX_CV_CHARS) : MAX_CV_CHARS;
  const input = cv + MAX_OFFER_CHARS + PROMPT_OVERHEAD_CHARS;
  const budget = rewriteBudget(cv);
  const bigger = truncationRetryBudget(budget);
  const cvAsks = GUARD_MAX_ASKS * 2; // each ask: the first request, then the truncation retry
  const typical = client.estimateCostEur(input, Math.ceil(cv / 2)) + client.estimateCostEur(input + 2 * LETTER_INPUT_CHARS, LETTER_TYPICAL_OUT_TOKENS);
  const max =
    client.estimateCostEur(cvAsks * input, GUARD_MAX_ASKS * (budget + bigger)) +
    client.estimateCostEur(LETTER_MAX_CALLS * (input + 2 * LETTER_INPUT_CHARS), LETTER_MAX_CALLS * bigger);
  return { typical: n * typical, max: n * max };
}

/** The ceiling of estimateDossierCostRangeEur. */
export function estimateDossierCostEur(client: AiClient, count: number, cvChars: number = MAX_CV_CHARS): number {
  return estimateDossierCostRangeEur(client, count, cvChars).max;
}
