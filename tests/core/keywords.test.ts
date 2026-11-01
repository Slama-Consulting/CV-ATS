import { describe, it, expect } from 'vitest';
import {
  extractKeywords,
  compareKeywords,
  SYNONYMS,
} from '../../src/core/keywords';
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
    expect(extractKeywords('zeta alpha alpha beta', 'en')).toEqual([
      'alpha',
      'zeta',
      'beta',
    ]);
    const many = Array.from({ length: 50 }, (_, i) => `terme${i}x`).join(' ');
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
      offer(`Certifications en Python ${longPad}`, 'fr'),
      'certification python',
    );
    expect(r.matched).toContain('python');
    expect(r.matched).toContain('certification');
  });

  it('EN offer + FR CV: shared tech terms matched, EN-only missing, no collapse', () => {
    const o = offer(
      `We need a developer with Python, Docker and SQL experience. Strong ownership, stakeholder alignment. ${longPad}`,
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
      `Nous cherchons un développeur React et Docker, avec gestion de projet et esprit d'équipe. ${longPad}`,
      'fr',
    );
    const cv = 'Software developer. React, Docker. Project management. Team player.';
    const r = compareKeywords(o, cv);
    expect(r.matched).toEqual(
      expect.arrayContaining(['react', 'docker', 'developer', 'project management', 'team']),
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
    const r = compareKeywords(offer(`alpha beta gamma ${longPad}`, 'en'), 'alpha beta bla');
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
