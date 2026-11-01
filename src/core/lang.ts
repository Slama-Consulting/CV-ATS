import type { Lang } from '../types';

// Function words only: they carry the language, not the topic. Words that are
// function words in both languages ("a", "on", "an"…) are left out so they
// cannot tip the vote. "est" is kept: it is a French verb form, and the English
// word "est" does not exist outside abbreviations.
const FR = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'et', 'ou', 'est', 'sont', 'dans',
  'pour', 'avec', 'sur', 'par', 'nous', 'vous', 'il', 'elle', 'ils', 'elles', 'je', 'au',
  'aux', 'ce', 'cette', 'ces', 'qui', 'que', 'dont', 'votre', 'vos', 'notre', 'nos',
  'son', 'sa', 'ses', 'leur', 'leurs', 'mais', 'pas', 'plus', 'chez', 'sera', 'serez',
  'être', 'avoir', 'été', 'très', 'entre', 'sans', 'sous', 'lors', 'afin', 'ainsi',
]);

const EN = new Set([
  'the', 'and', 'or', 'of', 'to', 'in', 'is', 'are', 'for', 'with', 'by', 'we', 'you',
  'he', 'she', 'they', 'it', 'this', 'that', 'these', 'those', 'which', 'who', 'your',
  'our', 'their', 'his', 'her', 'but', 'not', 'more', 'will', 'be', 'been', 'have', 'has',
  'from', 'at', 'as', 'an', 'into', 'about', 'than', 'would', 'should', 'can', 'may',
  'must', 'within', 'without', 'across',
]);

const MIN_HITS = 3;
const MIN_RATIO = 1.5;

/** French or English, by function-word counts. Defaults to 'fr' when unsure. */
export function detectLang(text: string): Lang {
  return detectLangConfident(text) ?? 'fr';
}

/** Like detectLang, but `undefined` when the text carries no clear signal. */
export function detectLangConfident(text: string): Lang | undefined {
  // Typographic apostrophes (l’équipe) count like straight ones (l'équipe).
  const words = text.toLowerCase().replace(/[’ʼ‘]/g, "'").match(/[a-zàâäçéèêëîïôöùûüÿœæ']+/g) ?? [];
  let fr = 0;
  let en = 0;
  for (const raw of words) {
    // "l'équipe", "d'un" → elided French articles count for French.
    if (/^(l|d|qu|j|n|s|c)'/.test(raw)) fr++;
    const w = raw.replace(/^[a-z]+'/, '');
    if (FR.has(w)) fr++;
    if (EN.has(w)) en++;
  }
  if (en >= MIN_HITS && en >= fr * MIN_RATIO) return 'en';
  if (fr >= MIN_HITS && fr >= en * MIN_RATIO) return 'fr';
  return undefined;
}
