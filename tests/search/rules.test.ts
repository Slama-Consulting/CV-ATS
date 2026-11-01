import { beforeEach, describe, expect, it, vi } from 'vitest';

const cov = vi.hoisted(() => ({ value: 0.5 }));
const real = vi.hoisted(() => ({ on: false }));
vi.mock('../../src/core/keywords', async (orig) => {
  const actual = await orig<typeof import('../../src/core/keywords')>();
  return {
    ...actual,
    compareKeywords: (...a: Parameters<typeof actual.compareKeywords>) =>
      real.on ? actual.compareKeywords(...a) : ({ coverage: cov.value } as ReturnType<typeof actual.compareKeywords>),
  };
});

import { dedupe, remoteTier, scoreListing } from '../../src/search/rules';
import { defaultProfile } from '../../src/search/profile';
import type { Listing } from '../../src/search/types';

function L(over: Partial<Listing> = {}): Listing {
  return {
    id: 'a',
    sourceId: 's',
    title: 'Android Developer',
    company: 'Acme',
    contract: 'freelance',
    remote: 'full',
    description: 'desc',
    lang: 'fr',
    ...over,
  };
}

beforeEach(() => {
  cov.value = 0.5;
  real.on = false;
});

describe('remoteTier', () => {
  it('maps remote modes to scale tiers', () => {
    expect(remoteTier(L({ remote: 'partial', onSiteDaysPerWeek: 2 }))).toBe('days1to2');
    expect(remoteTier(L({ remote: 'full' }))).toBe('full');
    expect(remoteTier(L({ remote: 'unknown' }))).toBe('unknown');
    expect(remoteTier(L({ remote: 'partial', onSiteDaysPerWeek: 3 }))).toBe('days3');
    expect(remoteTier(L({ remote: 'partial', onSiteDaysPerWeek: 4 }))).toBe('days4plus');
    expect(remoteTier(L({ remote: 'partial' }))).toBe('partialUnknown');
    expect(remoteTier(L({ remote: 'partial', occasional: true }))).toBe('occasional');
  });
});

describe('scoreListing', () => {
  const p = { ...defaultProfile(), minDailyRate: 400 };

  it('caps a rate below the floor', () => {
    const r = scoreListing(L({ rate: { max: 350, unit: 'day', currency: 'EUR' } }), 'cv', p);
    expect(r.cap).toBe('rate_below_floor');
    expect(r.score).toBe(2.4);
  });

  it('caps an annual salary for a freelance profile', () => {
    const r = scoreListing(L({ rate: { min: 45000, max: 55000, unit: 'year', currency: 'EUR' } }), 'cv', p);
    expect(r.cap).toBe('salaried');
    expect(r.decision).toBe('pass');
    expect(r.score).toBe(2.4);
    expect(r.parts.rate).toBe(3);
  });

  it('caps a cdi contract for a freelance profile', () => {
    expect(scoreListing(L({ contract: 'cdi' }), 'cv', p).cap).toBe('salaried');
  });

  it('missing rate gives 3 and a reason', () => {
    const r = scoreListing(L(), 'cv', p);
    expect(r.parts.rate).toBe(3);
    expect(r.reasons).toContain('search.reason.rateUnknown');
  });

  it('caps no remote', () => {
    expect(scoreListing(L({ remote: 'none' }), 'cv', p).cap).toBe('no_remote');
  });

  it('unknown remote gives 3.5 and a reason', () => {
    const r = scoreListing(L({ remote: 'unknown' }), 'cv', p);
    expect(r.parts.remote).toBe(3.5);
    expect(r.reasons).toContain('search.reason.remoteUnknown');
  });

  it('rate 5 at 1.2x the floor, 4 at the floor', () => {
    expect(scoreListing(L({ rate: { min: 480, unit: 'day', currency: 'EUR' } }), 'cv', p).parts.rate).toBe(5);
    expect(scoreListing(L({ rate: { min: 400, unit: 'day', currency: 'EUR' } }), 'cv', p).parts.rate).toBe(4);
  });

  it("Walid's case lands in apply/consider", () => {
    cov.value = 0.6;
    const r = scoreListing(
      L({ remote: 'partial', onSiteDaysPerWeek: 2, rate: { min: 490, max: 560, unit: 'day', currency: 'EUR' } }),
      'cv',
      p,
    );
    expect(r.score).toBe(4.0);
    expect(r.decision).toBe('apply');
    expect(r.cap).toBeUndefined();
  });

  it('decision thresholds', () => {
    cov.value = 0;
    const q = { ...p, weights: { fit: 1, remote: 0, rate: 0 } };
    expect(scoreListing(L(), 'cv', q).decision).toBe('pass');
    cov.value = 1;
    expect(scoreListing(L(), 'cv', q).decision).toBe('apply');
    cov.value = 0.625; // 3.5
    expect(scoreListing(L(), 'cv', q).decision).toBe('consider');
    cov.value = 0.5; // 3.0
    expect(scoreListing(L(), 'cv', q).decision).toBe('research');
  });
});

describe('scoreListing edge cases', () => {
  const p = { ...defaultProfile(), minDailyRate: 400 };

  it('rounds 3.95 up to 4.0 with the default weights', () => {
    cov.value = 0.59375; // fit 3.375
    const r = scoreListing(
      L({ remote: 'partial', onSiteDaysPerWeek: 2, rate: { min: 480, unit: 'day', currency: 'EUR' } }),
      'cv',
      p,
    );
    expect(r.score).toBe(4.0);
    expect(r.decision).toBe('apply');
  });

  it('never compares a yearly rate to the daily floor, even for contract any', () => {
    const r = scoreListing(
      L({ contract: 'cdi', rate: { min: 50000, unit: 'year', currency: 'EUR' } }),
      'cv',
      { ...p, contract: 'any' },
    );
    expect(r.parts.rate).toBe(3);
    expect(r.cap).toBeUndefined();
  });

  it('rate below floor wins over no_remote', () => {
    const r = scoreListing(L({ remote: 'none', rate: { max: 300, unit: 'day', currency: 'EUR' } }), 'cv', p);
    expect(r.cap).toBe('rate_below_floor');
    expect(r.score).toBe(1.8); // already under the cap: 0.4*3 + 0.4*1 + 0.2*1
  });

  it('days3 tier', () => {
    expect(remoteTier(L({ remote: 'partial', onSiteDaysPerWeek: 3 }))).toBe('days3');
    const r = scoreListing(L({ remote: 'partial', onSiteDaysPerWeek: 3 }), 'cv', p);
    expect(r.parts.remote).toBe(p.remoteScale.days3);
  });

  it('smoke test with the real keywords module', () => {
    real.on = true;
    const r = scoreListing(
      L({ description: 'Android developer Kotlin Jetpack Compose Gradle needed.', lang: 'en' }),
      'Android developer with Kotlin and Gradle experience.',
      p,
    );
    expect(Number.isFinite(r.score)).toBe(true);
    expect(r.score).toBeGreaterThanOrEqual(1);
    expect(r.score).toBeLessThanOrEqual(5);
  });
});

describe('dedupe', () => {
  it('strips only tracking params and keeps id-like ones', () => {
    const out = dedupe([
      L({ id: '1', title: 'A', company: 'A1', url: 'https://x.com/jobs?id=42&utm_medium=a&utm_campaign=b&fbclid=z' }),
      L({ id: '2', title: 'B', company: 'B1', url: 'https://x.com/jobs?id=42' }),
      L({ id: '3', title: 'C', company: 'C1', url: 'https://x.com/jobs?id=43' }),
      L({ id: '4', title: 'D', company: 'D1', url: 'https://x.com/jobs?ref=7' }),
      L({ id: '5', title: 'E', company: 'E1', url: 'https://x.com/jobs?ref=8' }),
    ]);
    expect(out.map((x) => x.id)).toEqual(['1', '3', '4', '5']);
  });

  it('merges same url ignoring tracking params, keeps the longest description', () => {
    const out = dedupe([
      L({ id: '1', url: 'https://x.com/job/1?utm_source=x', description: 'short' }),
      L({ id: '2', url: 'https://x.com/job/1', title: 'Other', company: 'Other', description: 'a much longer one' }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe('2');
  });

  it('merges same normalized title + company', () => {
    const out = dedupe([
      L({ id: '1', title: 'Android  Developer', company: 'ACME', description: 'x' }),
      L({ id: '2', title: 'android developer', company: 'Acme', description: 'xy' }),
    ]);
    expect(out).toHaveLength(1);
  });

  it('keeps distinct listings', () => {
    expect(dedupe([L({ id: '1', url: 'https://a.com/1' }), L({ id: '2', title: 'Z', url: 'https://a.com/2' })])).toHaveLength(2);
  });
});
