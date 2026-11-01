import { describe, expect, it } from 'vitest';
import { detectLang, detectLangConfident } from '../../src/core/lang';

describe('detectLangConfident', () => {
  it('is undefined without a clear signal', () => {
    expect(detectLangConfident('Data analyst')).toBeUndefined();
    expect(detectLangConfident('')).toBeUndefined();
  });
  it('returns the language when the signal is clear', () => {
    expect(detectLangConfident('Nous cherchons une personne pour notre équipe et nos clients')).toBe('fr');
    expect(detectLangConfident('We need someone for the team and the clients')).toBe('en');
  });
});

describe('detectLang', () => {
  it('detects French text', () => {
    expect(
      detectLang(
        "Nous recherchons un développeur pour rejoindre notre équipe. Vous serez en charge de la maintenance des applications et vous travaillerez avec les chefs de projet.",
      ),
    ).toBe('fr');
  });

  it('detects English text', () => {
    expect(
      detectLang(
        'We are looking for a developer to join our team. You will be in charge of maintaining the applications and you will work with the project managers.',
      ),
    ).toBe('en');
  });

  it('defaults to fr on empty text', () => {
    expect(detectLang('')).toBe('fr');
    expect(detectLang('   ')).toBe('fr');
  });

  it('defaults to fr when there is no signal (keywords only)', () => {
    expect(detectLang('Python Java SQL Docker Kubernetes')).toBe('fr');
  });

  it('defaults to fr when the signal is too weak', () => {
    expect(detectLang('Senior developer')).toBe('fr');
  });

  it('handles a short English job title with function words', () => {
    expect(detectLang('Head of sales for the new team and the clients')).toBe('en');
  });

  it('is not fooled by accents-free French', () => {
    expect(detectLang('Le poste est base a Paris et vous serez dans une equipe de dix personnes avec des clients')).toBe('fr');
  });
});

describe('typographic elisions', () => {
  it('counts l’, d’, qu’ with a curly apostrophe as French', () => {
    expect(detectLangConfident('l’équipe d’Acme qu’on aime')).toBe('fr');
    expect(detectLangConfident("l'équipe d'Acme qu'on aime")).toBe('fr');
  });
});
