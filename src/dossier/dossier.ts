// A job-application dossier: the tailored CV and the cover letter, written in parallel.
import type { AiClient } from '../ai/client';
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
