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

/** Light hand-written stemmer: plural endings only, FR and EN. */
function stem(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith('eaux')) return w.slice(0, -1);
  if (w.endsWith('aux')) return w.slice(0, -3) + 'al';
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (/(sses|xes|ches|shes|zes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

function tokenize(text: string): string[] {
  return stripAccents(text.toLowerCase())
    .split(/[^a-z0-9+#]+/)
    .filter((t) => t.length > 0 && !/^\d+$/.test(t))
    .map(stem);
}

interface Phrase {
  tokens: string[];
  canonical: string;
}

const PHRASES: Phrase[] = (() => {
  const out: Phrase[] = [];
  for (const [fr, en] of SYNONYMS) {
    const canonical = tokenize(en).join(' ');
    out.push({ tokens: tokenize(fr), canonical });
    out.push({ tokens: tokenize(en), canonical });
  }
  return out.sort((a, b) => b.tokens.length - a.tokens.length);
})();

/** Tokens (stemmed, stop words kept) with synonym phrases collapsed into one concept. */
function concepts(text: string): string[] {
  const toks = tokenize(text);
  const out: string[] = [];
  let i = 0;
  while (i < toks.length) {
    const hit = PHRASES.find(
      (p) =>
        p.tokens.length > 0 &&
        p.tokens.every((t, k) => toks[i + k] === t),
    );
    if (hit) {
      out.push(hit.canonical);
      i += hit.tokens.length;
    } else {
      out.push(toks[i]);
      i += 1;
    }
  }
  return out;
}

export function extractKeywords(text: string, lang: Lang): string[] {
  const stop = lang === 'fr' ? STOP_FR : STOP_EN;
  const freq = new Map<string, { n: number; first: number }>();
  concepts(text).forEach((c, idx) => {
    if (c.length < 2 || stop.has(c)) return;
    const e = freq.get(c);
    if (e) e.n += 1;
    else freq.set(c, { n: 1, first: idx });
  });
  return [...freq.entries()]
    .sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first)
    .slice(0, MAX_KEYWORDS)
    .map(([k]) => k);
}

export function compareKeywords(
  offer: Offer,
  cvText: string,
): {
  matched: string[];
  missing: string[];
  coverage: number;
  scoreOutOf30: number;
  degraded: boolean;
} {
  const offerText = [offer.title ?? '', offer.text].join(' ');
  const keywords = extractKeywords(offerText, offer.lang);
  const cvSet = new Set(concepts(cvText));
  const matched = keywords.filter((k) => cvSet.has(k));
  const missing = keywords.filter((k) => !cvSet.has(k));
  const words = offerText.split(/\s+/).filter(Boolean).length;
  const degraded = words < DEGRADED_WORDS || keywords.length === 0;
  const coverage = keywords.length === 0 ? 0 : matched.length / keywords.length;
  const raw = Math.round(coverage * 30);
  return {
    matched,
    missing,
    coverage,
    scoreOutOf30: degraded ? Math.min(raw, DEGRADED_CAP) : raw,
    degraded,
  };
}
