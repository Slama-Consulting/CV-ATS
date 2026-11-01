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
