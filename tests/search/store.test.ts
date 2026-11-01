import { describe, expect, it } from 'vitest';
import { defaultProfile } from '../../src/search/profile';
import { loadSearches, saveSearch, type SavedSearch } from '../../src/search/store';
import type { ScoredListing } from '../../src/search/types';

function mem(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  } as Storage;
}

function sl(i: number): ScoredListing {
  return {
    listing: { id: `l${i}`, sourceId: 's', title: `Android ${i}`, contract: 'freelance', remote: 'full', description: 'd', lang: 'fr' },
    rule: { score: 4, decision: 'apply', parts: { fit: 4, remote: 5, rate: 3 }, reasons: ['search.reason.x'] },
  };
}

function search(i: number, n = 1): SavedSearch {
  return { id: `r${i}`, at: 1000 + i, profile: defaultProfile(), listings: Array.from({ length: n }, (_, k) => sl(k)) };
}

describe('saved searches', () => {
  it('round-trips', () => {
    const s = mem();
    saveSearch(() => s, search(1, 3));
    const got = loadSearches(() => s);
    expect(got).toHaveLength(1);
    expect(got[0].id).toBe('r1');
    expect(got[0].listings).toHaveLength(3);
    expect(got[0].listings[0].listing.title).toBe('Android 0');
  });
  it('keeps only 10, newest first', () => {
    const s = mem();
    for (let i = 0; i < 11; i++) saveSearch(() => s, search(i));
    const got = loadSearches(() => s);
    expect(got).toHaveLength(10);
    expect(got[0].id).toBe('r10');
    expect(got.some((x) => x.id === 'r0')).toBe(false);
  });
  it('caps listings at 200 per entry', () => {
    const s = mem();
    saveSearch(() => s, search(1, 250));
    expect(loadSearches(() => s)[0].listings).toHaveLength(200);
  });
  it('returns [] on corrupted JSON', () => {
    const s = mem();
    s.setItem('cvpanel.search.runs', '{not json');
    expect(loadSearches(() => s)).toEqual([]);
  });
  it('does not throw when storage is full', () => {
    const s = mem();
    s.setItem = () => {
      throw new Error('quota');
    };
    expect(() => saveSearch(() => s, search(1))).not.toThrow();
  });
});
