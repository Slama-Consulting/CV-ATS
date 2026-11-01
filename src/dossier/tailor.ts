// CV tailored to one listing: the existing rewriter, with no findings and the listing as offer.
import type { AiClient } from '../ai/client';
import { rewriteCv } from '../ai/rewriter';
import type { Listing } from '../search/types';
import type { ExtractedDoc, Lang, Offer } from '../types';

export async function tailorCv(
  client: AiClient,
  cv: ExtractedDoc,
  l: Listing,
  outLang: Lang,
  answers: Record<string, string>,
  signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted();
  const withSignal: AiClient = { ...client, complete: (o) => client.complete({ ...o, signal }) };
  const offer: Offer = { title: l.title, text: l.description, lang: l.lang };
  return rewriteCv(withSignal, cv, offer, [], answers, outLang);
}
