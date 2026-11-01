import { describe, expect, it } from 'vitest';
import { findInventions, redactInventions } from '../../src/core/invention';

const original =
  'Jean Dupont\nChef de projet chez Acme Industries de janvier 2019 à mars 2022.\nÉquipe de 5 personnes. Budget 120 000 €.';

describe('findInventions', () => {
  it('flags an added "40 %" absent from original and answers', () => {
    const out = findInventions(original, 'Réduction des coûts de 40 % sur 5 personnes.', {});
    expect(out).toContain('40 %');
  });

  it('flags nothing when the number comes from the answers', () => {
    const out = findInventions(original, 'Réduction des coûts de 40% sur 5 personnes.', {
      q1: 'On a gagné 40 % de coûts',
    });
    expect(out).toEqual([]);
  });

  it('treats "40 %" and "40%" as equal', () => {
    expect(findInventions('Gain de 40%.', 'Gain de 40 %.', {})).toEqual([]);
  });

  it('normalizes thousands separators and accents/case', () => {
    expect(findInventions(original, 'Budget de 120.000 € géré.', {})).toEqual([]);
    expect(findInventions('Société GÉNÉRALE', 'Société Générale', {})).toEqual([]);
  });

  it('flags an invented year and an invented employer', () => {
    const out = findInventions(original, 'Chef de projet chez Globex Corporation depuis 2024.', {});
    expect(out).toContain('2024');
    expect(out).toContain('Globex Corporation');
  });

  it('does not flag placeholders', () => {
    expect(
      findInventions(
        original,
        'Réduction de [À COMPLÉTER : pourcentage] des coûts. [TO COMPLETE: 12 %]',
        {},
      ),
    ).toEqual([]);
  });

  it('does not flag list numbering or markdown headings', () => {
    expect(
      findInventions(original, '## Expérience\n1. Chef de projet chez Acme Industries', {}),
    ).toEqual([]);
  });

  it('does not flag translation FR to EN (months, Present, headings)', () => {
    const fr =
      'Expérience\nChef de projet chez Acme Industries de janvier 2019 à Présent.\nCompétences\nÉquipe de 5 personnes.';
    const en =
      '## Experience\nProject lead at Acme Industries from January 2019 to Present.\n## Skills\nTeam of 5 people.\n## Education\n## Languages\nEnglish, French';
    expect(findInventions(fr, en, {})).toEqual([]);
  });

  it('does not flag translation EN to FR', () => {
    const en = 'Project lead at Acme Industries from January 2019 to Present.';
    const fr = '## Expérience\nChef de projet chez Acme Industries de Janvier 2019 à Présent.';
    expect(findInventions(en, fr, {})).toEqual([]);
  });

  it('does not flag sentence-initial verbs followed by known names', () => {
    expect(findInventions(original, 'Led Acme Industries migration.', {})).toEqual([]);
  });
});

describe('redactInventions', () => {
  it('replaces each invented token with the placeholder', () => {
    const out = redactInventions(
      original,
      'Gain de 40 % chez Acme Industries en 2019.',
      {},
      '[À COMPLÉTER : x]',
    );
    expect(out).toBe('Gain de [À COMPLÉTER : x] chez Acme Industries en 2019.');
    expect(findInventions(original, out, {})).toEqual([]);
  });
});

describe('precision fixes', () => {
  const f = (o: string, r: string, a: Record<string, string> = {}) => findInventions(o, r, a);

  it('does not flag a bullet verb before a capitalised tool (I1)', () => {
    expect(f('Kubernetes clusters, Docker.', 'Managed Kubernetes clusters with Docker.')).toEqual([]);
    expect(f('Kubernetes clusters.', '- Managed Kubernetes clusters')).toEqual([]);
  });

  it('does not flag translated headings, countries, degrees (I2)', () => {
    const fr = 'Licence en informatique. Projet en Allemagne. Product owner.';
    const en = "## Key Achievements\nBachelor's Degree in Computer Science. Project in Germany. Product Owner.";
    expect(f(fr, en)).toEqual([]);
  });

  it('flags a cue-introduced invented employer, not a known one (I2)', () => {
    expect(f('Developer at Acme Corp.', 'Developer at Globex Inc.')).toEqual(['Globex Inc']);
    expect(f('Developer at Acme Corp.', 'Senior developer at Acme Corp.')).toEqual([]);
    expect(f('Chef de projet', 'Chef de projet - Initech')).toEqual(['Initech']);
    expect(f('Chef de projet, Initech', 'Chef de projet - Initech')).toEqual([]);
    expect(f('Dev', 'Dev @Hooli')).toEqual(['Hooli']);
  });

  it('canonicalizes numeric dates in both directions (I3)', () => {
    expect(f('Depuis janvier 2020.', 'Depuis 01/2020.')).toEqual([]);
    expect(f('Depuis 01/2020.', 'Since January 2020.')).toEqual([]);
    expect(f('Depuis 2020-01.', 'Depuis janvier 2020.')).toEqual([]);
    expect(f('De 03.2019 à 05.2021', 'From 03/2019 to May 2021')).toEqual([]);
    expect(f('Depuis janvier 2020.', 'Depuis mars 2020.')).toEqual(['mars 2020']);
  });

  it('does not flag a reformatted phone, email or URL (I3)', () => {
    expect(f('Tel 06 12 34 56 78', 'Tel +33 6 12 34 56 78')).toEqual([]);
    expect(f('Tel 06 12 34 56 78', 'Tel 06.12.34.56.78')).toEqual([]);
    expect(f('x', 'jean.dupont2020@mail.com https://site.fr/p/2024/12')).toEqual([]);
    expect(f('Tel 06 12 34 56 78', 'Tel 06 99 99 99 99')).toHaveLength(1);
  });

  it('does not merge a year into a following thousands group (I3)', () => {
    expect(f('En 2021, 150 clients.', 'En 2021 150 clients.')).toEqual([]);
    expect(f('En 2021, 150 clients.', 'En 2021 250 clients.')).toEqual(['250']);
  });

  it('treats percent spellings and bare numbers equivalently (I4)', () => {
    expect(f('Gain de 40 %', 'Gain de 40 pour cent')).toEqual([]);
    expect(f('Gain de 40 %', 'Gain of 40 percent and 40%')).toEqual([]);
    expect(f('Équipe de 40 personnes', 'Gain de 40 %')).toEqual([]);
  });

  it('expands k / M suffixes (I4)', () => {
    expect(f('Budget 10 000', 'Budget 10k')).toEqual([]);
    expect(f('Budget 10k', 'Budget 10000')).toEqual([]);
    expect(f('Budget 120 000 €', 'Budget 120k€')).toEqual([]);
    expect(f('CA 2 M€', 'CA 2 millions €')).toEqual([]);
    expect(f('Budget 10 000', 'Budget 12k')).toEqual(['12k']);
  });

  it('applies one separator rule (I4)', () => {
    for (const v of ['2 000', '2000', '2,000', '2.000']) expect(f('Total 2000', `Total ${v}`)).toEqual([]);
    expect(f('Note 2,5', 'Note 2.5')).toEqual([]);
    expect(f('Note 2,5', 'Note 2.500')).toHaveLength(1);
  });

  it('flags a changed number whose new value is nowhere in the original (M5)', () => {
    expect(f('Équipe de 3 personnes.', 'Équipe de 8 personnes.')).toEqual(['8']);
  });
});

describe('employer cue tightening and minor fixes (round 2)', () => {
  const f = findInventions;

  it('does not flag gated cues without a job-title word on the line', () => {
    expect(f('Python, SQL.', 'Expertise pour Python et SQL.', {})).toEqual([]);
    expect(f('Equipe.', 'Work for Germany.', {})).toEqual([]);
    expect(f('Equipe.', 'Developer for Germany, based at München.', {})).toEqual([]);
    expect(f('Chef de projet en Allemagne', 'Project manager for Germany', {})).toEqual([]);
    expect(f('Chef de projet', 'Chef de projet à Londres, manager at London office', {})).toEqual([]);
  });

  it('flags an absent employer after a gated cue when a job word precedes', () => {
    expect(f('Product Manager', 'Product Manager at Hooli', {})).toEqual(['Hooli']);
    expect(f('Product Manager', 'Product Manager at Hooli', {}, 'Nous cherchons un profil Hooli')).toEqual([]);
  });

  it('keeps chez unconditional, and the offer never whitelists it (M-10)', () => {
    expect(f('Chef de projet', 'Chef de projet chez Globex', {})).toEqual(['Globex']);
    expect(f('Dev', 'Travail chez Globex', {})).toEqual(['Globex']);
    // "Développeur chez <the hiring company>" claims a job the CV never had.
    expect(f('Dev', 'Travail chez Globex', {}, 'Globex recrute')).toEqual(['Globex']);
    expect(f('Dev', 'Développeur chez Globex', {}, 'Rejoignez Globex')).toEqual(['Globex']);
  });

  it('the offer never whitelists "@" or a dash after a job title (M-10)', () => {
    expect(f('Manager', 'Manager - Remote', {})).toEqual(['Remote']);
    expect(f('Manager', 'Manager - Remote', {}, 'Poste Remote')).toEqual(['Remote']);
    expect(f('Dev', 'Développeur @Globex', {}, 'Globex recrute')).toEqual(['Globex']);
    expect(f('Dev', 'Développeur — Globex', {}, 'Globex recrute')).toEqual(['Globex']);
  });

  it('the offer still whitelists the weak cues pour / for / à / at (M-10)', () => {
    expect(f('Dev', 'Développeur pour Globex', {}, 'Globex recrute')).toEqual([]);
    expect(f('Dev', 'Developer for Globex', {}, 'Globex is hiring')).toEqual([]);
    expect(f('Dev', 'Développeur pour Globex', {})).toEqual(['Globex']);
  });

  it('extraKnown never whitelists numbers', () => {
    expect(f('Dev', 'Gain de 40 %', {}, 'objectif 40 %')).toEqual(['40 %']);
  });

  it('treats a long digit run as an amount too', () => {
    expect(f('CA 120 000 000', 'CA 120M', {})).toEqual([]);
    expect(f('CA 120M', 'CA 120 000 000', {})).toEqual([]);
    expect(f('CA 120M', 'CA 120,000,000', {})).toEqual([]);
    expect(f('CA 120M', 'CA 130 000 000', {})).toEqual(['130 000 000']);
  });

  it('does not flag the day of a numeric date written out', () => {
    expect(f('Le 03/12/2019', 'Le 3 décembre 2019', {})).toEqual([]);
    expect(f('Le 2019-12-03', 'Le 3 December 2019', {})).toEqual([]);
  });
});

describe('widened job-title gate (round 3)', () => {
  const f = findInventions;
  it('catches real titles with stems, feminine forms and internships', () => {
    expect(f('Logiciel.', 'Ingénieure logiciel à Capgemini', {})).toEqual(['Capgemini']);
    expect(f('Stage.', 'Stage à Capgemini', {})).toEqual(['Capgemini']);
    expect(f('Internship.', 'Internship at Acme', {})).toEqual(['Acme']);
    expect(f('Software.', 'Software Engineer at X', {})).toEqual(['X']);
  });
  it('does not match unrelated words by prefix', () => {
    expect(f('Python.', 'Expertise pour Python et architecture pour Germany', {})).toEqual([]);
    expect(f('Python.', 'Engineering for Germany, Management at Berlin', {})).toEqual([]);
    expect(f('Python.', 'Développeuse web pour Python', {})).toEqual([]);
  });
  it('checks a line-initial "Chez"', () => {
    expect(f('Dev.', 'Chez Globex', {})).toEqual(['Globex']);
    expect(f('Dev, Globex.', 'Chez Globex', {})).toEqual([]);
  });
  it('handles cities after a job title', () => {
    expect(f('Chef de projet, Tunis.', 'Chef de projet à Tunis', {})).toEqual([]);
    expect(f('Dev.', 'Chef de projet à Tunis', {})).toEqual([]);
    expect(f('Dev.', 'Engineer at Casablanca, manager à Le Caire, developer at Geneva', {})).toEqual([]);
  });
});
