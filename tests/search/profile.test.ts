import { describe, expect, it } from 'vitest';
import { MAX_PROFILE_SOURCES, defaultProfile, loadProfile, saveProfile, validateProfile } from '../../src/search/profile';
import { DEFAULT_SOURCES, MAX_CUSTOM_SOURCES } from '../../src/search/sources';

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

describe('defaultProfile', () => {
  it('has the spec defaults', () => {
    const p = defaultProfile();
    expect(p.minDailyRate).toBe(400);
    expect(p.contract).toBe('freelance');
    expect(p.zone).toBe('France');
    expect(p.maxPerSource).toBe(50);
    expect(p.maxReports).toBe(10);
    const r = p.remoteScale;
    expect([r.full, r.occasional, r.days1to2, r.partialUnknown, r.days3, r.days4plus]).toEqual([5, 4.5, 4, 3.5, 3, 1]);
    expect(p.weights).toEqual({ fit: 0.4, remote: 0.4, rate: 0.2 });
  });
});

describe('validateProfile', () => {
  it('falls back on defaults for invalid values', () => {
    const p = validateProfile({ minDailyRate: -5, maxPerSource: 'x' });
    expect(p.minDailyRate).toBe(400);
    expect(p.maxPerSource).toBe(50);
  });
  it('caps titles at 10', () => {
    const titles = Array.from({ length: 20 }, (_, i) => `T${i}`);
    expect(validateProfile({ titles }).titles).toHaveLength(10);
  });
  it('falls back to default titles when empty or blank', () => {
    expect(validateProfile({ titles: [] }).titles).toEqual(defaultProfile().titles);
    expect(validateProfile({ titles: ['  ', ''] }).titles).toEqual(defaultProfile().titles);
  });
  it('falls back to default weights when they sum to 0', () => {
    expect(validateProfile({ weights: { fit: 0, remote: 0, rate: 0 } }).weights).toEqual(defaultProfile().weights);
  });
  it('falls back on out-of-range remoteScale and weights, and invalid contract', () => {
    const p = validateProfile({ remoteScale: { full: 99, days3: -1 }, weights: { fit: 5, remote: 'x' }, contract: 'bogus' });
    expect(p.remoteScale.full).toBe(5);
    expect(p.remoteScale.days3).toBe(3);
    expect(p.weights.fit).toBe(0.4);
    expect(p.weights.remote).toBe(0.4);
    expect(p.contract).toBe('freelance');
  });
  it('keeps every catalogue source plus the custom cap (35 ids), unique, and no more', () => {
    const ids = Array.from({ length: DEFAULT_SOURCES.length + MAX_CUSTOM_SOURCES + 3 }, (_, i) => `s${i}`);
    expect(MAX_PROFILE_SOURCES).toBe(DEFAULT_SOURCES.length + MAX_CUSTOM_SOURCES);
    expect(MAX_PROFILE_SOURCES).toBe(35);
    expect(validateProfile({ sourceIds: ids }).sourceIds).toEqual(ids.slice(0, 35));
    expect(validateProfile({ sourceIds: ['a', 'b', 'a', ' b ', 'c'] }).sourceIds).toEqual(['a', 'b', 'c']);
  });
  it('keeps an empty zone (no zone filter); only a missing or non-string zone falls back to France', () => {
    expect(validateProfile({ zone: '' }).zone).toBe('');
    expect(validateProfile({ zone: '   ' }).zone).toBe('');
    expect(validateProfile({ zone: ' Lyon ' }).zone).toBe('Lyon');
    expect(validateProfile({ zone: 'z'.repeat(90) }).zone).toBe('z'.repeat(80));
    expect(validateProfile({}).zone).toBe('France');
    expect(validateProfile({ zone: 5 }).zone).toBe('France');
  });
  it('handles non-objects', () => {
    expect(validateProfile(null)).toEqual(defaultProfile());
  });
});

describe('load/save profile', () => {
  it('returns the default when storage throws', () => {
    const bad = () => {
      throw new Error('blocked');
    };
    expect(loadProfile(bad)).toEqual(defaultProfile());
  });
  it('round-trips', () => {
    const s = mem();
    const p = { ...defaultProfile(), minDailyRate: 550, zone: 'Lyon' };
    saveProfile(() => s, p);
    expect(loadProfile(() => s)).toEqual(p);
  });
  it('does not throw when setItem fails', () => {
    const s = mem();
    s.setItem = () => {
      throw new Error('quota');
    };
    expect(() => saveProfile(() => s, defaultProfile())).not.toThrow();
  });
});
