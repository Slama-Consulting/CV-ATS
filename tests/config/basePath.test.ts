import { describe, expect, it } from 'vitest';
import { normalizeBase } from '../../vite.config';

describe('BASE_PATH normalisation', () => {
  it('defaults to relative URLs', () => {
    expect(normalizeBase(undefined)).toBe('./');
    expect(normalizeBase('  ')).toBe('./');
    expect(normalizeBase('./')).toBe('./');
  });

  it('adds the leading and trailing slash', () => {
    for (const v of ['my-repo', '/my-repo', 'my-repo/', '/my-repo/', ' /my-repo// ']) expect(normalizeBase(v)).toBe('/my-repo/');
    expect(normalizeBase('/')).toBe('/');
    expect(normalizeBase('a/b')).toBe('/a/b/');
  });

  it('keeps a full URL, with a trailing slash', () => {
    expect(normalizeBase('https://cdn.example.com/cv')).toBe('https://cdn.example.com/cv/');
  });
});
