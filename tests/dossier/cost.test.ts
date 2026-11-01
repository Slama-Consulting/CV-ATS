import { describe, expect, it } from 'vitest';
import type { AiClient } from '../../src/ai/client';
import { estimateDossierCostEur } from '../../src/dossier/dossier';

const client: AiClient = {
  complete: async () => '',
  probe: async () => {},
  estimateCostEur: (chars: number, out: number) => (chars / 3.5 + out * 5) / 1e6,
};

describe('estimateDossierCostEur', () => {
  it('is zero for no offer, and for anything that is not a positive count', () => {
    expect(estimateDossierCostEur(client, 0)).toBe(0);
    for (const n of [-1, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, 0.9]) {
      expect(estimateDossierCostEur(client, n)).toBe(0);
    }
  });

  it('grows with the number of offers, and is finite', () => {
    const costs = [1, 2, 3, 5, 10].map((n) => estimateDossierCostEur(client, n));
    for (let i = 1; i < costs.length; i++) expect(costs[i]!).toBeGreaterThan(costs[i - 1]!);
    expect(costs.every(Number.isFinite)).toBe(true);
    expect(costs[0]!).toBeGreaterThan(0);
  });

  it('is linear in the count (one CV and one letter per offer) and a fractional count rounds down', () => {
    const one = estimateDossierCostEur(client, 1);
    expect(estimateDossierCostEur(client, 4)).toBeCloseTo(4 * one, 12);
    expect(estimateDossierCostEur(client, 2.7)).toBeCloseTo(2 * one, 12);
  });

  it('counts a CV rewrite and a letter per offer, with capped inputs', () => {
    const calls: [number, number][] = [];
    const spy: AiClient = { ...client, estimateCostEur: (c, o) => (calls.push([c, o]), 1) };
    expect(estimateDossierCostEur(spy, 1)).toBe(2);
    expect(calls).toHaveLength(2);
    // The CV call is sized like a rewrite, the letter call by its own bound.
    expect(calls[0]![1]).toBeGreaterThan(calls[1]![1]);
    expect(calls[1]![1]).toBe(700);
  });

  it('a shorter CV costs less, never more than the capped one', () => {
    const short = estimateDossierCostEur(client, 3, 2000);
    const capped = estimateDossierCostEur(client, 3);
    const huge = estimateDossierCostEur(client, 3, 10_000_000);
    expect(short).toBeLessThan(capped);
    expect(huge).toBe(capped);
  });
});
