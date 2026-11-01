import type { Lang, Offer } from '../types';
import { CAPITALISED_FORMS, EXACT_CASE_FORMS, SKILLS } from './skillsLexicon';
import { NOISE_EN, NOISE_FR } from './keywordNoise';

const MAX_KEYWORDS = 30;
/** Non-lexicon terms are extras: at most this many, and only strong ones (I-4). */
const MAX_EXTRAS = 8;
/** An extra that is neither capitalised mid-sentence nor after ':' needs this score. */
const MIN_EXTRA_SCORE = 2;
const DEGRADED_WORDS = 40;
const DEGRADED_CAP = 15;

/** Bilingual equivalents [french, english]; both sides map to the English form. */
export const SYNONYMS: ReadonlyArray<readonly [string, string]> = [
  ['développeur', 'developer'],
  ['développement', 'development'],
  ['ingénieur', 'engineer'],
  ['gestion de projet', 'project management'],
  ['chef de projet', 'project manager'],
  ['travail en équipe', 'teamwork'],
  ['gestion', 'management'],
  ['responsable', 'manager'],
  ['analyse', 'analysis'],
  ['base de données', 'database'],
  ['données', 'data'],
  ['apprentissage automatique', 'machine learning'],
  ['intelligence artificielle', 'artificial intelligence'],
  ['conception', 'design'],
  ['tests', 'testing'],
  ['déploiement', 'deployment'],
  ['sécurité', 'security'],
  ['client', 'customer'],
  ['vente', 'sales'],
  ['réunion', 'meeting'],
  ['formation', 'training'],
  ['stage', 'internship'],
  ['alternance', 'apprenticeship'],
  ['anglais', 'english'],
  ['français', 'french'],
  ['résolution de problèmes', 'problem solving'],
  ['amélioration continue', 'continuous improvement'],
  ['assurance qualité', 'quality assurance'],
  ['rédaction', 'writing'],
];

const STOP_FR = new Set(
  (
    'a au aux avec ce ces cet cette dans de des du elle elles en et est etre sont ete sera ' +
    'il ils je la le les leur leurs lui ma mais me mes moi mon ne nos notre nous on ou par ' +
    'pas pour qu que qui sa se ses si son sur ta te tes toi ton tu un une vos votre vous ' +
    'y d l s c j m n t plus tres aussi comme entre chez sans sous vers donc car ni ' +
    'afin ainsi alors ont avez avons avoir fait faire peut etes serez poste h f'
  ).split(' '),
);

const STOP_EN = new Set(
  (
    'a an and are as at be been but by can do does for from had has have he her his i if in ' +
    'into is it its may me my no not of on or our she so such than that the their them then ' +
    'there these they this to too us was we were what when where which who will with would ' +
    'you your yours about also more most other some any all each both able etc via per'
  ).split(' '),
);

function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

const KEEP_S = new Set([
  'canvas', 'pandas', 'kubernetes', 'devops', 'aws', 'sas', 'analytics',
  'postgres', 'redis', 'js', 'ios', 'macos', 'cms', 'bus', 'plus',
]);

/** Light hand-written stemmer: plural endings only, FR and EN. */
function stem(w: string): string {
  if (w.length <= 3 || KEEP_S.has(w)) return w;
  if (w.endsWith('eaux')) return w.slice(0, -1);
  if (w.endsWith('aux')) return w.slice(0, -3) + 'al';
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ie') && w.length > 4) return w.slice(0, -2) + 'y';
  if (/(sses|xes|tches|shes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

interface Tok {
  surface: string;
  norm: string;
  key: string;
  index: number;
}

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  // "&" only inside a token: "FP&A" and "R&D" stay whole, "Marketing & Sales" splits.
  for (const m of text.matchAll(/[\p{L}\p{N}+#]+(?:&[\p{L}\p{N}+#]+)*/gu)) {
    const surface = m[0];
    const norm = stripAccents(surface.toLowerCase()).replace(/[^a-z0-9+#&]/g, '');
    if (norm.length === 0 || /^\d+$/.test(norm)) continue;
    out.push({ surface, norm, key: stem(norm), index: m.index ?? 0 });
  }
  return out;
}

function keyOf(text: string): string {
  return tokenize(text)
    .map((t) => t.key)
    .join(' ');
}

interface Phrase {
  tokens: string[];
  canonical: string;
  /** Ambiguous form: matches as a skill only when written exactly like this (AI, IA, SAS). */
  exact?: string;
  /** Common-word form: a skill only when capitalised mid-sentence or in a list (Excel, Tableau). */
  capitalised?: boolean;
}

const { PHRASES_BY_FIRST, LEXICON_KEYS } = (() => {
  const byTokens = new Map<string, Phrase>();
  const lexicon = new Set<string>();
  const add = (form: string, canonical: string): void => {
    const tokens = keyOf(form).split(' ').filter(Boolean);
    const id = tokens.join(' ');
    if (tokens.length === 0 || byTokens.has(id)) return;
    byTokens.set(id, {
      tokens,
      canonical,
      exact: EXACT_CASE_FORMS.has(form) ? form : undefined,
      capitalised: CAPITALISED_FORMS.has(form) || undefined,
    });
  };
  for (const [fr, en] of SYNONYMS) {
    const canonical = keyOf(en);
    add(fr, canonical);
    add(en, canonical);
  }
  for (const forms of SKILLS) {
    // An entry overlapping a synonym pair adopts that pair's canonical key.
    const known = forms.map((f) => byTokens.get(keyOf(f))).find(Boolean);
    const canonical = known?.canonical ?? keyOf(forms[0]);
    lexicon.add(canonical);
    for (const f of forms) add(f, canonical);
  }
  const byFirst = new Map<string, Phrase[]>();
  for (const p of byTokens.values()) {
    const list = byFirst.get(p.tokens[0]) ?? [];
    list.push(p);
    byFirst.set(p.tokens[0], list);
  }
  for (const list of byFirst.values()) list.sort((a, b) => b.tokens.length - a.tokens.length);
  return { PHRASES_BY_FIRST: byFirst, LEXICON_KEYS: lexicon };
})();

function noiseSet(words: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const w of words) {
    // Raw forms only: adding stems would make e.g. "très" (stem "tre") swallow other words.
    for (const t of tokenize(w)) out.add(t.norm);
  }
  return out;
}

const NOISE: Record<Lang, Set<string>> = { fr: noiseSet(NOISE_FR), en: noiseSet(NOISE_EN) };

/** Verb inflections (FR conjugations/infinitives, EN -ing/-ed/-ize); scored down, not removed. */
const VERB: Record<Lang, RegExp[]> = {
  fr: [/[^i]ons$/, /ez$/, /(erez|erons|eront|era|eras)$/, /[^m]ent$/, /^.{3,}ir$/, /^.{3,}er$/],
  en: [/^.{3,}ing$/, /^.{3,}ed$/, /(ize|ise|izes|ises|ized|ised|izing|ising)$/],
};

const W_LEXICON = 3;
const W_CAPITAL = 1.5;
const W_LIST = 1.3;
const W_VERB = 0.2;

interface Concept {
  key: string;
  label: string;
  /** single raw token (stop-word candidate) */
  norm?: string;
  lexicon: boolean;
  /**
   * An ambiguous lexicon form in its common-word use ("j'ai", "excel dans", "un
   * tableau"): never ranked as an offer keyword. On the CV side a capitalised-only
   * form still counts (a CV writing "excel" matches an offer asking for "Excel").
   */
  weak?: boolean;
  /**
   * The form failed its exact-case rule ("ai" in "j'ai", "sas", "bi"): it is an
   * ordinary word, so it counts on neither side.
   */
  wrongCase?: boolean;
  /** first token of the concept */
  tok: Tok;
  /** end offset (exclusive) of the concept's last token in the text */
  end: number;
}

/** True when the token at `index` starts a sentence, a line or a list item. */
function atSentenceStart(text: string, index: number): boolean {
  for (let i = index - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === '\n') return true;
    if (/\s/.test(ch)) continue;
    return /[.!?:;•·*\-–—«"“(\[]/.test(ch);
  }
  return true;
}

interface LineInfo {
  start: number;
  /** index of the first ':' on the line, or Infinity */
  colon: number;
  bullet: boolean;
  /** the line's letters are all capitals (a heading) */
  heading: boolean;
}

/** Per-line facts computed once, so ranking stays linear on long single-line inputs. */
function lineIndex(text: string): (index: number) => LineInfo {
  const lines: LineInfo[] = [];
  let start = 0;
  for (const line of text.split('\n')) {
    const c = line.indexOf(':');
    const letters = line.replace(/[^\p{L}]/gu, '');
    lines.push({
      start,
      colon: c === -1 ? Infinity : start + c,
      bullet: /^\s*([-*•·–—]|\d+[.)])\s/.test(line),
      heading: letters.length > 0 && letters === letters.toUpperCase() && letters !== letters.toLowerCase(),
    });
    start += line.length + 1;
  }
  return (index) => {
    let lo = 0;
    let hi = lines.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lines[mid].start <= index) lo = mid;
      else hi = mid - 1;
    }
    return lines[lo];
  };
}

function isCapitalised(text: string, tok: Tok, line: LineInfo): boolean {
  const first = tok.surface[0];
  if (!first || first === first.toLowerCase() || first !== first.toUpperCase()) return false;
  // A whole line in capitals is a heading, not a proper noun.
  return !line.heading && !atSentenceStart(text, tok.index);
}

/** Concepts with synonym/lexicon phrases collapsed; stop words kept, to be filtered by caller. */
function concepts(text: string): Concept[] {
  const toks = tokenize(text);
  const out: Concept[] = [];
  let lineAt: ((index: number) => LineInfo) | undefined;
  /** Case/context rules of ambiguous lexicon forms (computed only for those). */
  const usedAsSkill = (p: Phrase, first: Tok, surface: string): boolean => {
    if (p.exact !== undefined) return surface === p.exact;
    if (p.capitalised) {
      lineAt ??= lineIndex(text);
      const line = lineAt(first.index);
      return isCapitalised(text, first, line) || line.bullet || line.colon < first.index;
    }
    return true;
  };
  let i = 0;
  while (i < toks.length) {
    const hit = PHRASES_BY_FIRST.get(toks[i].key)?.find((p) =>
      p.tokens.every((t, k) => toks[i + k]?.key === t),
    );
    if (hit) {
      const last = toks[i + hit.tokens.length - 1];
      // The offer's own spelling, punctuation included (CI/CD, Node.js, d'équipe).
      const surface = text.slice(toks[i].index, last.index + last.surface.length).replace(/\s+/g, ' ');
      const lexicon = LEXICON_KEYS.has(hit.canonical);
      out.push({
        key: hit.canonical,
        label: surface,
        lexicon,
        weak: lexicon && !usedAsSkill(hit, toks[i], surface),
        wrongCase: lexicon && hit.exact !== undefined && surface !== hit.exact,
        tok: toks[i],
        end: last.index + last.surface.length,
      });
      i += hit.tokens.length;
    } else {
      out.push({
        key: toks[i].key,
        label: toks[i].surface,
        norm: toks[i].norm,
        lexicon: false,
        tok: toks[i],
        end: toks[i].index + toks[i].surface.length,
      });
      i += 1;
    }
  }
  return out;
}

/**
 * True when the concept IS a whole list item: "Outils : Looker, Qonto." or
 * "- Qonto". A word inside a longer item ("audit technique, choix des mots") is not.
 */
function isListItem(text: string, start: number, end: number): boolean {
  let i = start - 1;
  while (i >= 0 && /[ \t\u00a0]/.test(text[i])) i--;
  const before = i < 0 ? '\n' : text[i];
  let j = end;
  while (j < text.length && /[ \t\u00a0]/.test(text[j])) j++;
  const after = j >= text.length ? '\n' : text[j];
  // A dash or bullet opens an item only after a space or a line start ("mots-clés" is one word).
  const bullet = /[•·*\-–—]/.test(before) && (i === 0 || /\s/.test(text[i - 1]));
  return (bullet || /[:,;/(]/.test(before)) && /[,;./)\n\r]/.test(after);
}

/**
 * Ranks offer concepts by score = sum over occurrences of a weight:
 * lexicon skills ×3, capitalised mid-sentence (non-lexicon) ×1.5, in a list
 * line or after ':' ×1.3, verb inflection (non-lexicon) ×0.2. Stop words and
 * posting boilerplate are dropped. Ties keep first-occurrence order.
 *
 * The list is NOT filled up to MAX_KEYWORDS: every lexicon skill is kept, but a
 * non-lexicon term (an "extra") must be capitalised mid-sentence or be a whole
 * list item at least once, or reach MIN_EXTRA_SCORE; at most MAX_EXTRAS extras are kept.
 */
function rank(text: string, lang: Lang): { key: string; label: string }[] {
  const stop = lang === 'fr' ? STOP_FR : STOP_EN;
  const noise = NOISE[lang];
  const verbs = VERB[lang];
  const lineAt = lineIndex(text);
  const freq = new Map<string, { score: number; first: number; label: string; lexicon: boolean; strong: boolean }>();
  concepts(text).forEach((c, idx) => {
    if (c.key.length < 2 || c.weak) return;
    if (!c.lexicon) {
      if (c.norm !== undefined && (stop.has(c.norm) || stop.has(c.key))) return;
      if (noise.has(c.key) || (c.norm !== undefined && noise.has(c.norm))) return;
    }
    const line = lineAt(c.tok.index);
    const capital = !c.lexicon && isCapitalised(text, c.tok, line);
    let w = c.lexicon ? W_LEXICON : 1;
    if (capital) w *= W_CAPITAL;
    if (line.bullet || line.colon < c.tok.index) w *= W_LIST;
    if (!c.lexicon && !capital && c.norm !== undefined && verbs.some((r) => r.test(c.norm as string))) {
      w *= W_VERB;
    }
    const strong = capital || isListItem(text, c.tok.index, c.end);
    const e = freq.get(c.key);
    if (e) {
      e.score += w;
      e.strong ||= strong;
    } else {
      freq.set(c.key, { score: w, first: idx, label: c.label, lexicon: c.lexicon, strong });
    }
  });
  let extras = 0;
  return [...freq.entries()]
    .sort((a, b) => b[1].score - a[1].score || a[1].first - b[1].first)
    .filter(([, e]) => {
      if (e.lexicon) return true;
      if (!e.strong && e.score < MIN_EXTRA_SCORE) return false;
      extras += 1;
      return extras <= MAX_EXTRAS;
    })
    .slice(0, MAX_KEYWORDS)
    .map(([key, e]) => ({ key, label: e.label }));
}

/** Placeholders left by the writer ([À COMPLÉTER : …] / [TO COMPLETE: …]), never CV content. */
const PLACEHOLDER_RE = /\[(?:À|A) COMPL[ÉE]TER[^\]\n]*\]|\[TO COMPLETE[^\]\n]*\]/giu;

/** Same-length blanking of placeholders, so offsets stay valid. */
export function maskPlaceholders(text: string): string {
  return text.replace(PLACEHOLDER_RE, (m) => ' '.repeat(m.length));
}

export interface SkillOccurrence {
  key: string;
  label: string;
  start: number;
  end: number;
  /** ambiguous form in its common-word use (offer side: not a skill) */
  weak: boolean;
  /** failed its exact-case rule: an ordinary word on both sides */
  wrongCase: boolean;
}

/** Every skills-lexicon concept in `text`, with its span (placeholders masked). */
export function lexiconOccurrences(text: string): SkillOccurrence[] {
  return concepts(maskPlaceholders(text))
    .filter((c) => c.lexicon)
    .map((c) => ({
      key: c.key,
      label: c.label,
      start: c.tok.index,
      end: c.end,
      weak: c.weak === true,
      wrongCase: c.wrongCase === true,
    }));
}

export function extractKeywords(text: string, lang: Lang): string[] {
  return rank(text, lang).map((r) => r.key);
}

export function compareKeywords(
  offer: Offer,
  cvText: string,
): {
  matched: string[];
  missing: string[];
  matchedLabels: string[];
  missingLabels: string[];
  coverage: number;
  scoreOutOf30: number;
  degraded: boolean;
} {
  const offerText = [offer.title ?? '', offer.text].join(' ');
  const ranked = rank(offerText, offer.lang);
  // A placeholder naming a missing skill is not the skill.
  const cvSet = new Set(
    concepts(maskPlaceholders(cvText))
      .filter((c) => !c.wrongCase)
      .map((c) => c.key),
  );
  const m = ranked.filter((r) => cvSet.has(r.key));
  const x = ranked.filter((r) => !cvSet.has(r.key));
  const words = offerText.split(/\s+/).filter(Boolean).length;
  const degraded = words < DEGRADED_WORDS || ranked.length === 0;
  const coverage = ranked.length === 0 ? 0 : m.length / ranked.length;
  const raw = Math.round(coverage * 30);
  return {
    matched: m.map((r) => r.key),
    missing: x.map((r) => r.key),
    matchedLabels: m.map((r) => r.label),
    missingLabels: x.map((r) => r.label),
    coverage,
    scoreOutOf30: degraded ? Math.min(raw, DEGRADED_CAP) : raw,
    degraded,
  };
}
