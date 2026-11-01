import type { Lang, Offer } from '../types';

const MAX_KEYWORDS = 30;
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
  ['équipe', 'team'],
  ['entreprise', 'company'],
  ['compétence', 'skill'],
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
}

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  for (const m of text.matchAll(/[\p{L}\p{N}+#]+/gu)) {
    const surface = m[0];
    const norm = stripAccents(surface.toLowerCase()).replace(/[^a-z0-9+#]/g, '');
    if (norm.length === 0 || /^\d+$/.test(norm)) continue;
    out.push({ surface, norm, key: stem(norm) });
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
}

const PHRASES: Phrase[] = (() => {
  const out: Phrase[] = [];
  for (const [fr, en] of SYNONYMS) {
    const canonical = keyOf(en);
    out.push({ tokens: keyOf(fr).split(' '), canonical });
    out.push({ tokens: keyOf(en).split(' '), canonical });
  }
  return out.sort((a, b) => b.tokens.length - a.tokens.length);
})();

interface Concept {
  key: string;
  label: string;
  /** single raw token (stop-word candidate) */
  norm?: string;
}

/** Concepts with synonym phrases collapsed; stop words kept, to be filtered by caller. */
function concepts(text: string): Concept[] {
  const toks = tokenize(text);
  const out: Concept[] = [];
  let i = 0;
  while (i < toks.length) {
    const hit = PHRASES.find(
      (p) => p.tokens.every((t, k) => toks[i + k]?.key === t),
    );
    if (hit) {
      out.push({
        key: hit.canonical,
        label: toks
          .slice(i, i + hit.tokens.length)
          .map((t) => t.surface)
          .join(' '),
      });
      i += hit.tokens.length;
    } else {
      out.push({ key: toks[i].key, label: toks[i].surface, norm: toks[i].norm });
      i += 1;
    }
  }
  return out;
}

function rank(text: string, lang: Lang): { key: string; label: string }[] {
  const stop = lang === 'fr' ? STOP_FR : STOP_EN;
  const freq = new Map<string, { n: number; first: number; label: string }>();
  concepts(text).forEach((c, idx) => {
    if (c.key.length < 2) return;
    if (c.norm !== undefined && (stop.has(c.norm) || stop.has(c.key))) return;
    const e = freq.get(c.key);
    if (e) e.n += 1;
    else freq.set(c.key, { n: 1, first: idx, label: c.label });
  });
  return [...freq.entries()]
    .sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first)
    .slice(0, MAX_KEYWORDS)
    .map(([key, e]) => ({ key, label: e.label }));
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
  const cvSet = new Set(concepts(cvText).map((c) => c.key));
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
