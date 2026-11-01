import { describe, it, expect, beforeEach } from 'vitest';
import { fr } from '../../src/i18n/fr';
import { en } from '../../src/i18n/en';
import { t, setLang, getLang } from '../../src/i18n';

describe('i18n', () => {
  beforeEach(() => setLang('fr'));

  it('fr and en have identical key sets', () => {
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());
  });

  it('t of a missing key returns the key and does not throw', () => {
    expect(() => t('missing.key')).not.toThrow();
    expect(t('missing.key')).toBe('missing.key');
  });

  it('score.partial says partiel in fr and partial in en', () => {
    setLang('fr');
    expect(t('score.partial')).toMatch(/partiel/i);
    setLang('en');
    expect(t('score.partial')).toMatch(/partial/i);
  });

  it('setLang / getLang round-trip', () => {
    setLang('en');
    expect(getLang()).toBe('en');
  });

  it('interpolates {n}', () => {
    expect(t('missing.{n}', { n: 3 })).toBe('missing.3');
    setLang('fr');
    expect(t('score.partialOf', { n: 2, total: 6 })).toContain('2');
    expect(t('score.partialOf', { n: 2, total: 6 })).not.toContain('{');
  });

  it('no string promises compatibility or ranking', () => {
    for (const d of [fr, en]) {
      for (const v of Object.values(d)) {
        expect(v).not.toMatch(/100\s?%|top\s?3/i);
      }
    }
  });
});
