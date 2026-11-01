import { describe, expect, it } from 'vitest';
import { findUnsupportedSkills, redactUnsupportedSkills } from '../../src/core/skillGuard';
import { compareKeywords } from '../../src/core/keywords';
import type { Offer } from '../../src/types';

const offer: Offer = {
  text:
    'Contrôleur de gestion H/F. Vous maîtrisez Kubernetes, Power BI et les normes IFRS. ' +
    'Vous préparez le reporting mensuel avec Excel.',
  lang: 'fr',
};
const cv = 'Camille Martin\nContrôleuse de gestion chez Acme.\nReporting mensuel sous Excel.';
const strip = (s: string) => s.replace(/\[(?:À COMPLÉTER|TO COMPLETE)[^\]]*\]/g, '');

describe('findUnsupportedSkills', () => {
  it('flags offer skills absent from the CV and answers but present in the rewrite', () => {
    const out = 'Compétences : Kubernetes, Power BI, IFRS, Excel, reporting.';
    expect(findUnsupportedSkills(offer, cv, {}, out).sort()).toEqual(['IFRS', 'Kubernetes', 'Power BI']);
  });

  it('allows a skill the candidate confirmed in an answer', () => {
    const out = 'Compétences : Kubernetes, Power BI.';
    expect(findUnsupportedSkills(offer, cv, { q1: 'Oui, Kubernetes chez Acme en 2022.' }, out)).toEqual(['Power BI']);
  });

  it('a negative answer naming the skill does not whitelist it', () => {
    const out = 'Compétences : Kubernetes.';
    expect(findUnsupportedSkills(offer, cv, { q1: 'Non, jamais utilisé Kubernetes.' }, out)).toEqual(['Kubernetes']);
  });

  it('is case-insensitive, respects word boundaries and ignores placeholders', () => {
    expect(findUnsupportedSkills(offer, cv, {}, 'Maîtrise de KUBERNETES.')).toEqual(['Kubernetes']);
    expect(findUnsupportedSkills(offer, cv, {}, 'Projet Kubernetesque et ifrsx.')).toEqual([]);
    expect(findUnsupportedSkills(offer, cv, {}, '[À COMPLÉTER : Kubernetes ?]')).toEqual([]);
  });

  it('never flags skills the CV already has, nor skills the offer does not ask for', () => {
    expect(findUnsupportedSkills(offer, cv, {}, 'Excel, reporting, Python.')).toEqual([]);
  });
});

describe('redactUnsupportedSkills', () => {
  it('replaces every unsupported occurrence with a localized placeholder (FR)', () => {
    const out = redactUnsupportedSkills(offer, cv, {}, 'Compétences : Kubernetes, Power BI, IFRS.\nExpert kubernetes.', 'fr');
    expect(out).toContain('[À COMPLÉTER : Kubernetes ?]');
    expect(out).toContain('[À COMPLÉTER : Power BI ?]');
    expect(out).toContain('[À COMPLÉTER : IFRS ?]');
    expect(strip(out)).not.toMatch(/kubernetes|power bi|ifrs/i);
  });

  it('uses the English placeholder', () => {
    const o: Offer = { text: 'We need Kubernetes and Power BI skills for this financial analyst role.', lang: 'en' };
    const out = redactUnsupportedSkills(o, 'Analyst at Acme. Excel.', {}, 'Skills: Kubernetes, Excel.', 'en');
    expect(out).toBe('Skills: [TO COMPLETE: Kubernetes?], Excel.');
  });

  it('keyword coverage of the guarded text does not reward the invented skills', () => {
    const invented = 'Compétences : Kubernetes, Power BI, IFRS, Excel, reporting.';
    const guarded = redactUnsupportedSkills(offer, cv, {}, invented, 'fr');
    const honest = compareKeywords(offer, 'Compétences : Excel, reporting.');
    expect(compareKeywords(offer, guarded).matched).toEqual(honest.matched);
    expect(compareKeywords(offer, invented).matched.length).toBeGreaterThan(honest.matched.length);
  });
});

describe('PowerBI spelling variants', () => {
  it('a rewrite writing "PowerBI" is caught', () => {
    expect(findUnsupportedSkills(offer, cv, {}, 'Outils : PowerBI.')).toEqual(['Power BI']);
    expect(findUnsupportedSkills(offer, cv, {}, 'Outils : Power-BI.')).toEqual(['Power BI']);
  });

  it('an offer asking "PowerBI" matches a CV with "Power BI"', () => {
    const o: Offer = { text: 'Outils : PowerBI, Excel. Reporting mensuel pour la direction financière du groupe.', lang: 'fr' };
    expect(compareKeywords(o, 'Tableaux de bord sous Power BI.').matchedLabels).toContain('PowerBI');
  });
});
