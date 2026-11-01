// "No invented skill" guard (spec §3, final review C-1). A rewrite must never claim
// a skill, tool, method, certification or degree the posting asks for when neither
// the CV nor the candidate's answers mention it. Precision first: only concepts of
// the curated skills lexicon count (generic posting words are never redacted), with
// the lexicon's own case/context rules ("Excel", "IA", "SAS"...).
import { lexiconOccurrences } from './keywords';
import { tFor } from '../i18n';
import type { Lang, Offer } from '../types';

// "Non, jamais utilisé Kubernetes" names the skill but does not support it.
const NEGATIVE_ANSWER = /^\s*(?:non|no|nope|jamais|never|aucune?|none|pas)\b/i;

function offerText(offer: Offer): string {
  return `${offer.title ?? ''}\n${offer.text}`;
}

/** Offer skills (key → offer label) that neither the CV nor the answers support. */
function unsupportedTargets(offer: Offer, originalCv: string, answers: Record<string, string>): Map<string, string> {
  const support = [originalCv, ...Object.values(answers).filter((a) => !NEGATIVE_ANSWER.test(a))].join('\n');
  const have = new Set(
    lexiconOccurrences(support)
      .filter((o) => !o.wrongCase)
      .map((o) => o.key),
  );
  const out = new Map<string, string>();
  for (const o of lexiconOccurrences(offerText(offer))) {
    if (o.weak || o.wrongCase || have.has(o.key) || out.has(o.key)) continue;
    out.set(o.key, o.label);
  }
  return out;
}

/** Occurrences in `rewritten` (placeholders ignored) of offer skills nobody supports. */
function claims(offer: Offer, originalCv: string, answers: Record<string, string>, rewritten: string) {
  const targets = unsupportedTargets(offer, originalCv, answers);
  if (targets.size === 0) return { targets, spans: [] };
  // Same counting rule as the keyword score on the CV side: every form but wrong-case ones.
  const spans = lexiconOccurrences(rewritten).filter((o) => !o.wrongCase && targets.has(o.key));
  return { targets, spans };
}

/**
 * Offer skills absent from `originalCv` and `answers` but present in `rewritten`,
 * as the offer's display labels (each once, in order of first appearance).
 */
export function findUnsupportedSkills(
  offer: Offer,
  originalCv: string,
  answers: Record<string, string>,
  rewritten: string,
): string[] {
  const { targets, spans } = claims(offer, originalCv, answers, rewritten);
  return [...new Set(spans.map((s) => targets.get(s.key) as string))];
}

/** The placeholder that replaces an unsupported skill: "[À COMPLÉTER : X ?]" / "[TO COMPLETE: X?]". */
export function skillPlaceholder(label: string, lang: Lang): string {
  return `[${tFor(lang, 'writer.skillPlaceholder', { label })}]`;
}

/** Replaces every occurrence of an unsupported offer skill with its placeholder. */
export function redactUnsupportedSkills(
  offer: Offer,
  originalCv: string,
  answers: Record<string, string>,
  rewritten: string,
  lang: Lang,
): string {
  const { targets, spans } = claims(offer, originalCv, answers, rewritten);
  let out = rewritten;
  for (const s of [...spans].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, s.start) + skillPlaceholder(targets.get(s.key) as string, lang) + out.slice(s.end);
  }
  return out;
}
