import { describe, expect, it } from 'vitest';
import { LIMITS, validateRequest } from '../../extension/lib/protocol.js';
import { capText, classifyPage, readPageText } from '../../extension/lib/text.js';
import { MAX_PASTE_CHARS } from '../../src/search/parsePaste';

describe('validateRequest', () => {
  it('keeps the cap equal to the panel paste cap', () => {
    expect(LIMITS.maxTextChars).toBe(MAX_PASTE_CHARS);
  });
  it('accepts the simple types and drops unknown keys', () => {
    expect(validateRequest({ type: 'ping', evil: 1 })).toEqual({ ok: true, request: { type: 'ping' } });
    expect(validateRequest({ type: 'arm' }).ok).toBe(true);
    expect(validateRequest({ type: 'forget' }).ok).toBe(true);
    expect(validateRequest({ type: 'read', sourceId: 'malt', x: 1 })).toEqual({ ok: true, request: { type: 'read', sourceId: 'malt' } });
  });
  it('accepts a well-formed open', () => {
    const r = validateRequest({ type: 'open', tabs: [{ sourceId: 'a', url: 'https://malt.fr/', extra: 1 }], catalogueHosts: ['malt.fr'] });
    expect(r).toEqual({ ok: true, request: { type: 'open', tabs: [{ sourceId: 'a', url: 'https://malt.fr/' }], catalogueHosts: ['malt.fr'] } });
  });
  it.each([
    [null],
    ['ping'],
    [[]],
    [{}],
    [{ type: 'eval' }],
    [{ type: 'read' }],
    [{ type: 'read', sourceId: '' }],
    [{ type: 'read', sourceId: 5 }],
    [{ type: 'read', sourceId: 'x'.repeat(61) }],
    [{ type: 'open', tabs: [], catalogueHosts: [] }],
    [{ type: 'open', tabs: 'x', catalogueHosts: [] }],
    [{ type: 'open', tabs: [{ sourceId: 'a' }], catalogueHosts: [] }],
    [{ type: 'open', tabs: [{ sourceId: 'a', url: 5 }], catalogueHosts: [] }],
    [{ type: 'open', tabs: [{ sourceId: 'a', url: 'https://x.y/' + 'a'.repeat(LIMITS.maxUrlChars) }], catalogueHosts: [] }],
    [{ type: 'open', tabs: [{ sourceId: 'a', url: 'https://malt.fr/' }], catalogueHosts: [5] }],
    [{ type: 'open', tabs: [{ sourceId: 'a', url: 'https://malt.fr/' }] }],
    [{ type: 'open', tabs: Array.from({ length: LIMITS.maxTabs + 1 }, (_, i) => ({ sourceId: `s${i}`, url: 'https://malt.fr/' })), catalogueHosts: [] }],
    [{ type: 'open', tabs: [{ sourceId: 'a', url: 'https://malt.fr/' }], catalogueHosts: Array.from({ length: LIMITS.maxHosts + 1 }, () => 'a.fr') }],
  ])('refuses %j', (raw) => {
    expect(validateRequest(raw).ok).toBe(false);
  });
});

describe('text cap and page classes', () => {
  it('caps and flags truncation', () => {
    expect(capText('abc', 5)).toEqual({ text: 'abc', truncated: false });
    expect(capText('abcdef', 5)).toEqual({ text: 'abcde', truncated: true });
    expect(capText(undefined as unknown as string, 5)).toEqual({ text: '', truncated: false });
  });
  it('readPageText reads innerText only, capped', () => {
    const g = globalThis as unknown as { document?: unknown };
    const old = g.document;
    g.document = { body: { innerText: 'x'.repeat(30) }, readyState: 'complete' };
    try {
      expect(readPageText(10)).toEqual({ text: 'x'.repeat(10), truncated: true, readyState: 'complete' });
      g.document = { body: null, readyState: 'loading' };
      expect(readPageText(10)).toEqual({ text: '', truncated: false, readyState: 'loading' });
    } finally {
      g.document = old;
    }
  });
  const long = 'Développeur Android freelance Paris 600 euros par jour remote. '.repeat(30);
  it('classifies a normal page as read', () => {
    expect(classifyPage({ url: 'https://www.malt.fr/s?q=android', text: long })).toBe('read');
  });
  it('a long results page that merely has a "Se connecter" link is still read', () => {
    expect(classifyPage({ url: 'https://www.malt.fr/s', text: `Se connecter ${long.repeat(2)}` })).toBe('read');
  });
  it('classifies blank and near-blank pages as empty', () => {
    expect(classifyPage({ url: 'https://www.malt.fr/', text: '' })).toBe('empty');
    expect(classifyPage({ url: 'https://www.malt.fr/', text: '   \n  ' })).toBe('empty');
    expect(classifyPage({ url: 'https://www.malt.fr/', text: 'Chargement' })).toBe('empty');
  });
  it('suspects a login wall from the path or from short wall wording', () => {
    expect(classifyPage({ url: 'https://www.linkedin.com/authwall?trk=x', text: long })).toBe('login_wall');
    expect(classifyPage({ url: 'https://www.upwork.com/ab/account-security/login', text: long })).toBe('login_wall');
    expect(classifyPage({ url: 'https://www.malt.fr/s', text: 'Connectez-vous pour voir les résultats.' })).toBe('login_wall');
    expect(classifyPage({ url: 'https://fr.indeed.com/jobs', text: 'Just a moment... Verify you are human' })).toBe('login_wall');
  });
});
