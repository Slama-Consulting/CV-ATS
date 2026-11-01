import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  extractKeywords,
  compareKeywords,
  SYNONYMS,
} from '../../src/core/keywords';
import { SKILLS } from '../../src/core/skillsLexicon';
import type { Offer } from '../../src/types';

const longPad = Array.from({ length: 45 }, () => 'bla').join(' ');

function offer(text: string, lang: 'fr' | 'en', title?: string): Offer {
  return { text, lang, title };
}

describe('extractKeywords', () => {
  it('ignore accents and case', () => {
    expect(extractKeywords('Développeur', 'fr')).toEqual(
      extractKeywords('developpeur', 'fr'),
    );
  });

  it('merges simple plurals', () => {
    expect(extractKeywords('certifications certification', 'fr')).toHaveLength(1);
    expect(extractKeywords('databases database', 'en')).toHaveLength(1);
  });

  it('drops FR and EN stop words', () => {
    expect(extractKeywords('le la les de des et pour avec', 'fr')).toEqual([]);
    expect(extractKeywords('the and for with of to', 'en')).toEqual([]);
  });

  it('ranks by frequency, ties by first occurrence, max 30', () => {
    // I-4: a plain word now needs two occurrences (or capital / list item) to count.
    expect(extractKeywords('zeta zeta alpha alpha alpha beta beta', 'en')).toEqual([
      'alpha',
      'zeta',
      'beta',
    ]);
    // I-4: only lexicon skills can fill the list; 40 of them are capped at 30.
    const many = SKILLS.slice(0, 40).map((f) => f[0]).join(', ');
    expect(extractKeywords(many, 'fr')).toHaveLength(30);
  });

  it('collapses multi-word synonyms into one keyword', () => {
    expect(extractKeywords('gestion de projet', 'fr')).toEqual(
      extractKeywords('project management', 'en'),
    );
  });
});

describe('SYNONYMS', () => {
  it('has about 25+ high-value pairs', () => {
    expect(SYNONYMS.length).toBeGreaterThanOrEqual(25);
  });
});

describe('compareKeywords', () => {
  it('matches regardless of accents/case/plurals', () => {
    const r = compareKeywords(
      // I-4: "certification" appears twice (a lone plain word is not a keyword any more).
      offer(`Certifications en Python. Certification exigée. ${longPad}`, 'fr'),
      'certification python',
    );
    expect(r.matched).toContain('python');
    expect(r.matched).toContain('certification');
  });

  it('EN offer + FR CV: shared tech terms matched, EN-only missing, no collapse', () => {
    const o = offer(
      // I-4: "developer" twice, so the plain synonym still ranks.
      `We need a developer with Python, Docker and SQL experience. Developer first. Strong ownership, stakeholder alignment. ${longPad}`,
      'en',
    );
    const cv =
      'Développeur avec Python, Docker et SQL. Expérience en gestion de projet.';
    const r = compareKeywords(o, cv);
    expect(r.matched).toEqual(
      expect.arrayContaining(['python', 'docker', 'sql', 'developer']),
    );
    expect(r.missing).toEqual(expect.arrayContaining(['ownership']));
    expect(r.coverage).toBeGreaterThan(0);
    expect(r.degraded).toBe(false);
  });

  it('FR offer + EN CV: shared tech terms and synonyms matched', () => {
    const o = offer(
      // I-4: "développeur" twice, so the plain synonym still ranks.
      `Nous cherchons un développeur React et Docker, avec gestion de projet et esprit d'équipe. Poste de développeur. ${longPad}`,
      'fr',
    );
    const cv = 'Software developer. React, Docker. Project management. Team player.';
    const r = compareKeywords(o, cv);
    expect(r.matched).toEqual(
      // was 'team': équipe/team alone is boilerplate now; "esprit d'équipe" / "team player" count as teamwork
      expect.arrayContaining(['react', 'docker', 'developer', 'project management', 'teamwork']),
    );
    expect(r.coverage).toBeGreaterThan(0);
  });

  it('title-only offer is degraded and capped at 15', () => {
    const r = compareKeywords(offer('', 'en', 'Python Docker SQL'), 'Python Docker SQL');
    expect(r.coverage).toBe(1);
    expect(r.degraded).toBe(true);
    expect(r.scoreOutOf30).toBe(15);
  });

  it('100% coverage on real offer gives 30', () => {
    const r = compareKeywords(
      offer(`python docker ${longPad}`, 'en'),
      `python docker bla`,
    );
    expect(r.coverage).toBe(1);
    expect(r.degraded).toBe(false);
    expect(r.scoreOutOf30).toBe(30);
  });

  it('partial coverage is rounded', () => {
    // I-4: alpha/beta/gamma written as list items, so they count as keywords.
    const r = compareKeywords(offer(`Tools: alpha, beta, gamma. ${longPad}`, 'en'), 'alpha beta bla');
    // alpha beta gamma bla -> 3/4
    expect(r.scoreOutOf30).toBe(Math.round(0.75 * 30));
  });

  it('no keywords never yields NaN', () => {
    const r = compareKeywords(offer('', 'fr'), 'quelque chose');
    expect(r.coverage).toBe(0);
    expect(r.scoreOutOf30).toBe(0);
    expect(r.degraded).toBe(true);
    expect(Number.isNaN(r.coverage)).toBe(false);
  });
});

describe('display labels', () => {
  it('returns offer surface forms parallel to keys', () => {
    const o = offer(
      `Python, Kubernetes, PostgreSQL et DevOps. Gestion de projet. ${longPad}`,
      'fr',
    );
    const r = compareKeywords(o, 'rien');
    expect(r.missingLabels).toEqual(
      expect.arrayContaining(['Python', 'Kubernetes', 'PostgreSQL', 'DevOps', 'Gestion de projet']),
    );
    expect(r.missing).toContain('project management');
    expect(r.missing).toContain('kubernetes');
    expect(r.matchedLabels).toHaveLength(r.matched.length);
    expect(r.missingLabels).toHaveLength(r.missing.length);
    const r2 = compareKeywords(o, 'Python Kubernetes');
    expect(r2.matchedLabels).toEqual(expect.arrayContaining(['Python', 'Kubernetes']));
    expect(r2.matchedLabels).toHaveLength(r2.matched.length);
  });
});

describe('stop words and stemming', () => {
  it('filters stop words before stemming', () => {
    const k = extractKeywords('dans sans alors avons très python', 'fr');
    expect(k).toEqual(['python']);
    expect(extractKeywords('does python', 'en')).toEqual(['python']);
    for (const bad of ['dan', 'san', 'alor', 'avon', 'tre', 'doe']) {
      expect(extractKeywords(`${bad} ${bad}`, 'fr')).not.toEqual([]); // sanity: stems themselves are not stop words (twice: I-4)
    }
  });

  it('aligns singular and plural', () => {
    expect(extractKeywords('technologie technologies', 'fr')).toHaveLength(1);
    expect(extractKeywords('Specs: size, sizes.', 'en')).toHaveLength(1); // "size" reads as an -ize verb: list items (I-4)
    expect(extractKeywords('cache caches', 'en')).toHaveLength(1);
    expect(extractKeywords('Tasks: optimize, optimizes.', 'en')).toHaveLength(1); // list items (I-4)
    expect(extractKeywords('match matches', 'en')).toHaveLength(1);
  });

  it('keeps final s on known tech names', () => {
    // list items, so plain words count (I-4)
    expect(extractKeywords('Tools: canvas, canva.', 'en')).toHaveLength(2);
    expect(extractKeywords('Tools: pandas, panda.', 'en')).toHaveLength(2);
  });
});


describe('keyword quality on realistic postings', () => {
  const read = (f: string) =>
    readFileSync(fileURLToPath(new URL(`../fixtures/offers/${f}`, import.meta.url)), 'utf8');
  const n = (s: string) =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const FORBIDDEN = [
    'recherchons', 'rejoindre', 'charge', 'travaillerez', 'poste', 'mission', 'missions',
    'candidat', 'candidats', 'candidature', 'join', 'looking', 'role', 'candidate', 'apply',
  ];
  const top15 = (text: string, lang: 'fr' | 'en') =>
    compareKeywords(offer(text, lang), '').missingLabels.slice(0, 15).map(n);

  it('FR posting: top 15 holds the skills and none of the boilerplate/verbs', () => {
    const top = top15(read('fr-dev-fullstack.txt'), 'fr');
    for (const skill of ['react', 'typescript', 'docker', 'ci/cd', 'gestion de projet', 'scrum', 'anglais courant', 'node.js']) {
      expect(top).toContain(skill);
    }
    for (const bad of FORBIDDEN) expect(top).not.toContain(bad);
  });

  it('EN posting: top 15 holds the skills and none of the boilerplate/verbs', () => {
    const top = top15(read('en-data-engineer.txt'), 'en');
    for (const skill of ['python', 'sql', 'apache spark', 'kafka', 'airflow', 'aws', 'terraform', 'docker']) {
      expect(top).toContain(skill);
    }
    for (const bad of FORBIDDEN) expect(top).not.toContain(bad);
  });

  it('no forbidden word anywhere in the 30 extracted keys', () => {
    const keys = [
      ...extractKeywords(read('fr-dev-fullstack.txt'), 'fr'),
      ...extractKeywords(read('en-data-engineer.txt'), 'en'),
    ];
    for (const bad of FORBIDDEN) expect(keys).not.toContain(bad);
  });

  it('a lexicon term wins over a more frequent boilerplate word', () => {
    const k = extractKeywords('poste poste poste candidat candidat Kubernetes', 'fr');
    expect(k[0]).toBe('kubernetes');
    expect(k).not.toContain('poste');
  });

  it('a lexicon term outranks a more frequent ordinary word', () => {
    const k = extractKeywords('bureau bureau Terraform', 'fr');
    expect(k[0]).toBe('terraform');
  });

  it('verb inflections rank below nouns of equal frequency', () => {
    // list items, so plain words count (I-4)
    const fr = extractKeywords('Tâches : proposez, cartographie.', 'fr');
    expect(fr[0]).toBe(extractKeywords('Tâches : cartographie.', 'fr')[0]);
    const en = extractKeywords('Tasks: optimizing, deployed, warehouse.', 'en');
    expect(en[0]).toBe('warehouse');
  });

  it('team/équipe only counts as the teamwork soft skill', () => {
    expect(extractKeywords('équipe équipe équipe python', 'fr')).toEqual(['python']);
    expect(extractKeywords("travail d'équipe", 'fr')).toEqual(extractKeywords('teamwork', 'en'));
  });

  it('keeps punctuation in display forms of lexicon tools', () => {
    const r = compareKeywords(offer(`Stack : Node.js, CI/CD et C++. ${longPad}`, 'fr'), '');
    expect(r.missingLabels).toEqual(expect.arrayContaining(['Node.js', 'CI/CD', 'C++']));
    const r2 = compareKeywords(offer(`Profil : diplôme d'ingénieur, travail d’équipe. ${longPad}`, 'fr'), '');
    expect(r2.missingLabels).toEqual(expect.arrayContaining(["diplôme d'ingénieur", 'travail d’équipe']));
  });

  it('coverage is 1 on a CV holding every lexicon skill of the posting', () => {
    const text =
      'Nous recherchons un candidat pour rejoindre notre équipe : React, TypeScript, Docker, Kubernetes, ' +
      'gestion de projet, Scrum, anglais courant. Le poste est à pourvoir, la mission est passionnante. ' +
      'Vous travaillerez en charge du produit avec une entreprise qui recrute. ' +
      Array.from({ length: 20 }, () => 'candidature poste').join(' ');
    const r = compareKeywords(
      offer(text, 'fr'),
      'React TypeScript Docker Kubernetes, gestion de projet, Scrum, anglais courant, produit',
    );
    expect(r.missing).toEqual([]);
    expect(r.coverage).toBe(1);
  });

  it('degraded title-only posting stays capped at 15 with lexicon terms', () => {
    const r = compareKeywords(offer('', 'fr', 'Développeur React TypeScript'), 'React TypeScript développeur');
    expect(r.degraded).toBe(true);
    expect(r.coverage).toBe(1);
    expect(r.scoreOutOf30).toBe(15);
  });

  it('is deterministic', () => {
    const t = read('fr-dev-fullstack.txt');
    expect(extractKeywords(t, 'fr')).toEqual(extractKeywords(t, 'fr'));
    expect(extractKeywords(t, 'fr').length).toBeLessThanOrEqual(30);
  });
});

describe('ambiguous lexicon forms (case and context rules)', () => {
  const labels = (text: string, lang: 'fr' | 'en') =>
    compareKeywords(offer(`${text} ${longPad}`, lang), '').missingLabels;

  it("\"j'ai\" and \"ai-je\" never yield an \"ai\" keyword", () => {
    expect(extractKeywords("j'ai piloté, ai-je dit, j’ai livré", 'fr')).not.toContain('artificial intelligence');
    expect(labels("j'ai piloté le projet, ai-je dit", 'fr').map((l) => l.toLowerCase())).not.toContain('ai');
  });

  it('"IA générative" and "AI engineer" keep the AI skill', () => {
    expect(labels('Vous travaillerez sur l’IA générative.', 'fr')).toContain('IA');
    expect(labels('We hire an AI engineer.', 'en')).toContain('AI');
  });

  it('"sea freight" is not the SEA skill', () => {
    // As a lexicon skill (x3, twice) "sea" would outrank python (x3, once); as a plain word (x1) it cannot.
    expect(extractKeywords('sea freight, sea Python', 'en')[0]).toBe('python');
    expect(labels('sea freight', 'en')).not.toContain('SEA');
  });

  it('"Microsoft Excel" keeps Excel; "excel dans son travail" does not', () => {
    expect(labels('Maîtrise de Microsoft Excel.', 'fr')).toContain('Microsoft Excel');
    expect(labels('Bonne maîtrise d’Excel et de Python.', 'fr')).toContain('Excel');
    expect(labels('Elle excel dans son travail.', 'fr').map((l) => l.toLowerCase())).not.toContain('excel');
  });

  it('a common-word form in its skill case still matches a lowercase CV mention', () => {
    const r = compareKeywords(offer(`Outils : Excel, Tableau. ${longPad}`, 'fr'), 'excel et tableau');
    expect(r.matchedLabels).toEqual(expect.arrayContaining(['Excel', 'Tableau']));
  });

  it('"tableau" and "master" as plain words are not skills', () => {
    const l = labels('Un tableau de chiffres. Il faut master the basics.', 'en').map((x) => x.toLowerCase());
    expect(l).not.toContain('tableau');
    expect(l).not.toContain('master');
  });

  it('gerund skills are not demoted as verbs: monitoring is in the EN fixture top 30', () => {
    const t = readFileSync(fileURLToPath(new URL('../fixtures/offers/en-data-engineer.txt', import.meta.url)), 'utf8');
    expect(compareKeywords(offer(t, 'en'), '').missingLabels.map((x) => x.toLowerCase())).toContain('monitoring');
    expect(extractKeywords('debugging profiling Python', 'en').slice(0, 2)).toEqual(['debugging', 'profiling']);
  });
});

describe('exact-case rule on the CV side', () => {
  const ia = offer(`Compétences : IA, Python. ${longPad}`, 'fr');
  const iaLabel = (r: ReturnType<typeof compareKeywords>, list: 'matchedLabels' | 'missingLabels') => r[list].includes('IA');

  it('a CV with "j\'ai" / "ai-je" does not have the IA skill', () => {
    const r = compareKeywords(ia, "J'ai piloté Python. Ai-je dit j’ai livré ? ai-je");
    expect(iaLabel(r, 'missingLabels')).toBe(true);
    expect(iaLabel(r, 'matchedLabels')).toBe(false);
  });

  it('a CV with "IA générative" or "AI" has it', () => {
    expect(iaLabel(compareKeywords(ia, 'Projets en IA générative.'), 'matchedLabels')).toBe(true);
    expect(iaLabel(compareKeywords(ia, 'Built AI products.'), 'matchedLabels')).toBe(true);
  });

  it('capitalised-only forms stay lenient: a lowercase "excel" CV matches "Excel"', () => {
    const r = compareKeywords(offer(`Outils : Excel. ${longPad}`, 'fr'), 'je maîtrise excel');
    expect(r.matchedLabels).toContain('Excel');
  });

  it('"sas" as an ordinary word does not match SAS; "SAS" does', () => {
    const sas = offer(`Outils : SAS, Python. ${longPad}`, 'fr');
    expect(compareKeywords(sas, "Passage par le sas d'entrée.").missingLabels).toContain('SAS');
    expect(compareKeywords(sas, 'Analyses sous SAS.').matchedLabels).toContain('SAS');
  });
});

describe('smoke-test regression: French "vous" verb forms are not keywords', () => {
  it('maîtrisez / travaillez never become missing keywords', () => {
    const offer = { text: 'Vous maîtrisez Docker et Kubernetes, vous travaillez avec Git et PostgreSQL dans une équipe produit.', lang: 'fr' as const };
    const labels = compareKeywords(offer, 'Camille, React').missingLabels.map((l) => l.toLowerCase());
    expect(labels).not.toContain('maîtrisez');
    expect(labels).not.toContain('travaillez');
    expect(labels).toContain('kubernetes');
  });
});

describe('I-4: a short, clean keyword list (no noisy tail)', () => {
  const read = (f: string) =>
    readFileSync(fileURLToPath(new URL(`../fixtures/offers/${f}`, import.meta.url)), 'utf8');
  const n = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const NOISE_SEEN = [
    'suivre', 'performances', 'comptes', 'france', 'campagnes', 'acquisition',
    'prepare', 'monthly', 'management', 'maintain', 'models', 'fp', 'financial', 'analyst',
  ];
  const labelsOf = (f: string, lang: 'fr' | 'en') => compareKeywords(offer(read(f), lang), '').missingLabels.map(n);

  it('FR digital-marketing posting: the skills are in the top 15', () => {
    // SEO is first written « référencement naturel (SEO) »: that spelling is its label.
    const r = compareKeywords(offer(read('fr-digital-marketing.txt'), 'fr'), '');
    const top = [...r.missingLabels.slice(0, 15).map(n), ...r.missing.slice(0, 15)];
    for (const skill of ['seo', 'google analytics', 'mailchimp', 'photoshop', 'google ads']) {
      expect(top, skill).toContain(skill);
    }
    // Shopify is named once, in prose (no list bonus): it is kept, but ranks lower.
    expect(r.missing).toContain('shopify');
  });

  it('EN financial-analyst posting: the skills are in the top 15', () => {
    const l = labelsOf('en-financial-analyst.txt', 'en');
    for (const skill of ['forecasting', 'ifrs', 'power bi', 'acca', 'netsuite', 'fp&a']) {
      expect(l.slice(0, 15), skill).toContain(skill);
    }
  });

  it('none of the observed noise words appears anywhere in the returned keywords', () => {
    for (const [f, lang] of [
      ['fr-digital-marketing.txt', 'fr'],
      ['en-financial-analyst.txt', 'en'],
      ['fr-dev-fullstack.txt', 'fr'],
      ['en-data-engineer.txt', 'en'],
    ] as const) {
      const all = [...labelsOf(f, lang), ...extractKeywords(read(f), lang)];
      for (const bad of NOISE_SEEN) expect(all, `${f}: ${bad}`).not.toContain(bad);
    }
  });

  it('does not fill up to 30: lexicon hits plus at most 8 extras', () => {
    const many = Array.from({ length: 50 }, (_, i) => `terme${i}x terme${i}x`).join(' ');
    expect(extractKeywords(many, 'fr')).toHaveLength(8);
    const k = extractKeywords(`Python Docker ${many}`, 'fr');
    expect(k.slice(0, 2)).toEqual(['python', 'docker']);
    expect(k).toHaveLength(10);
  });

  it('a lone ordinary word is not a keyword; capitalised mid-sentence or after ":" it can be', () => {
    expect(extractKeywords('nous aimons la cartographie', 'fr')).toEqual([]);
    expect(extractKeywords('Nous utilisons Looker Studio et Qonto', 'fr')).toContain('qonto');
    expect(extractKeywords('Outils : cartographie', 'fr')).toHaveLength(1);
  });

  it('keeps "&" inside tokens: FP&A and R&D are one keyword each', () => {
    const r = compareKeywords(offer(`Équipe FP&A et R&D. ${longPad}`, 'fr'), '');
    expect(r.missingLabels).toEqual(expect.arrayContaining(['FP&A', 'R&D']));
    expect(r.missingLabels.map(n)).not.toContain('fp');
  });
});
