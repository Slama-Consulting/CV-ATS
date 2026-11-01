// A job-application dossier: the tailored CV and the cover letter, written in parallel.
import type { AiClient } from '../ai/client';
import { rewriteBudget } from '../ai/rewriter';
import { MAX_CV_CHARS, MAX_OFFER_CHARS } from '../ai/untrusted';
import type { Listing } from '../search/types';
import { AiError, type AiErrorKind, type ExtractedDoc, type Lang } from '../types';
import { writeLetter, type LetterInputs } from './letter';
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

const LETTER_OUT_TOKENS = 700;
const PROMPT_OVERHEAD_CHARS = 3000;

/**
 * Estimated cost of `count` dossiers, an UPPER bound on the sizes: per offer one tailored CV
 * (output sized like a rewrite) and one letter (about 700 tokens out), each reading the capped
 * CV and the capped listing. Retries (no-invention, truncation) are not counted.
 * `cvChars` is the real CV length when known (capped); zero for no offer.
 */
export function estimateDossierCostEur(client: AiClient, count: number, cvChars: number = MAX_CV_CHARS): number {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  if (n === 0) return 0;
  const cv = Number.isFinite(cvChars) && cvChars > 0 ? Math.min(cvChars, MAX_CV_CHARS) : MAX_CV_CHARS;
  const input = cv + MAX_OFFER_CHARS + PROMPT_OVERHEAD_CHARS;
  const perOffer = client.estimateCostEur(input, rewriteBudget(cv)) + client.estimateCostEur(input, LETTER_OUT_TOKENS);
  return n * perOffer;
}
