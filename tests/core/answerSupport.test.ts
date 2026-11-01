import { describe, expect, it } from 'vitest';
import { answerSupportText } from '../../src/core/answerSupport';
import { findUnsupportedSkills } from '../../src/core/skillGuard';
import { compareKeywords } from '../../src/core/keywords';
import type { Offer } from '../../src/types';

const offer: Offer = {
  text: 'Contrôleur de gestion. Vous maîtrisez Kubernetes et Power BI. Reporting mensuel sous Excel.',
  lang: 'fr',
};
const cv = 'Camille Martin\nContrôleuse de gestion chez Acme.\nReporting mensuel sous Excel.';
const OUT = 'Compétences : Kubernetes, Power BI.';
const unsupported = (answer: string) => findUnsupportedSkills(offer, cv, { q1: answer }, OUT).sort();

describe('negation-aware answer support', () => {
  it('"Je n\'ai jamais utilisé Kubernetes" does not support Kubernetes', () => {
    expect(unsupported("Je n'ai jamais utilisé Kubernetes")).toEqual(['Kubernetes', 'Power BI']);
    expect(answerSupportText({ q1: "Je n'ai jamais utilisé Kubernetes" })).not.toMatch(/kubernetes/i);
  });

  it('"I have never used Kubernetes" does not support Kubernetes', () => {
    expect(unsupported('I have never used Kubernetes')).toEqual(['Kubernetes', 'Power BI']);
    expect(unsupported("I haven't used Kubernetes")).toEqual(['Kubernetes', 'Power BI']);
  });

  it('"yes power bi, kubernetes no": Power BI supported, Kubernetes not', () => {
    expect(unsupported('yes power bi, kubernetes no')).toEqual(['Kubernetes']);
  });

  it('"Non pour Kubernetes, oui Power BI": Power BI supported, Kubernetes not', () => {
    expect(unsupported('Non pour Kubernetes, oui Power BI')).toEqual(['Kubernetes']);
  });

  it('"Oui, j\'ai utilisé Kubernetes pendant 2 ans" supports Kubernetes', () => {
    expect(unsupported("Oui, j'ai utilisé Kubernetes pendant 2 ans")).toEqual(['Power BI']);
  });

  it('"Non, mais Kubernetes me plaît" stays unsupported', () => {
    expect(unsupported('Non, mais Kubernetes me plaît')).toEqual(['Kubernetes', 'Power BI']);
  });

  it('a skill named only in negated clauses stays a missing keyword', () => {
    const support = `${cv}\n${answerSupportText({ q1: "Je n'ai jamais utilisé Kubernetes", q2: 'oui Power BI chez Acme' })}`;
    const r = compareKeywords(offer, support);
    expect(r.missingLabels).toContain('Kubernetes');
    expect(r.missingLabels).not.toContain('Power BI');
  });
});

describe('a trailing bare negation withdraws the preceding skill mention', () => {
  for (const answer of ['Kubernetes, non', 'Kubernetes? Non.', 'Kubernetes, no', 'Do I know Kubernetes? No.', 'I lack Kubernetes', 'Kubernetes: unfamiliar']) {
    it(`"${answer}" does not support Kubernetes`, () => {
      expect(unsupported(answer)).toEqual(['Kubernetes', 'Power BI']);
    });
  }

  it('affirmative echo forms keep working', () => {
    expect(answerSupportText({ q1: 'Terraform oui, Kubernetes non' })).toMatch(/terraform/i);
    expect(answerSupportText({ q1: 'Terraform oui, Kubernetes non' })).not.toMatch(/kubernetes/i);
    expect(unsupported('Kubernetes : oui, Power BI : non')).toEqual(['Power BI']);
    expect(unsupported("Oui, j'ai utilisé Kubernetes pendant 2 ans")).toEqual(['Power BI']);
    expect(unsupported('Non, mais Kubernetes me plaît')).toEqual(['Kubernetes', 'Power BI']);
  });
});
