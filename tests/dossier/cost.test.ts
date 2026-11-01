import { describe, expect, it } from 'vitest';
import type { AiClient } from '../../src/ai/client';
import { GUARD_MAX_ASKS, rewriteBudget, truncationRetryBudget } from '../../src/ai/rewriter';
import { estimateDossierCostEur, estimateDossierCostRangeEur } from '../../src/dossier/dossier';
import { MAX_CALLS, MAX_INPUT_CHARS } from '../../src/dossier/letter';

const client: AiClient = {
  complete: async () => '',
  probe: async () => {},
  estimateCostEur: (chars: number, out: number) => (chars / 3.5 + out * 5) / 1e6,
};
/** Linear and exact: input chars / 1000 + output tokens. */
const exact = { estimateCostEur: (c: number, o: number) => c / 1000 + o } as unknown as AiClient;

describe('estimateDossierCostEur (the ceiling)', () => {
  it('is zero for no offer, and for anything that is not a positive count', () => {
    expect(estimateDossierCostEur(client, 0)).toBe(0);
    for (const n of [-1, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, 0.9]) {
      expect(estimateDossierCostEur(client, n)).toBe(0);
      expect(estimateDossierCostRangeEur(client, n)).toEqual({ typical: 0, max: 0 });
    }
  });

  it('grows with the number of offers, and is finite', () => {
    const costs = [1, 2, 3, 5, 10].map((n) => estimateDossierCostEur(client, n));
    for (let i = 1; i < costs.length; i++) expect(costs[i]!).toBeGreaterThan(costs[i - 1]!);
    expect(costs.every(Number.isFinite)).toBe(true);
    expect(costs[0]!).toBeGreaterThan(0);
  });

  it('is linear in the count and a fractional count rounds down', () => {
    const one = estimateDossierCostEur(client, 1);
    expect(estimateDossierCostEur(client, 4)).toBeCloseTo(4 * one, 12);
    expect(estimateDossierCostEur(client, 2.7)).toBeCloseTo(2 * one, 12);
  });

  it('is the real worst case: the CV rewrite asks twice, the letter makes its 3 requests, each with the 1.5x budget', () => {
    const cv = 30000;
    const input = cv + 8000 + 3000;
    const budget = rewriteBudget(cv);
    const bigger = truncationRetryBudget(budget);
    const cvPart = (2 * GUARD_MAX_ASKS * input) / 1000 + GUARD_MAX_ASKS * (budget + bigger);
    const letterPart = (MAX_CALLS * (input + 2 * MAX_INPUT_CHARS)) / 1000 + MAX_CALLS * bigger;
    expect(GUARD_MAX_ASKS).toBe(2);
    expect(MAX_CALLS).toBe(3);
    expect(estimateDossierCostRangeEur(exact, 1).max).toBe(cvPart + letterPart);
    expect(estimateDossierCostEur(exact, 3)).toBe(3 * (cvPart + letterPart));
  });

  it('the ceiling is at least the typical cost (two normal calls), for any CV length', () => {
    for (const cv of [100, 2000, 9000, 30000, 1e9]) {
      const r = estimateDossierCostRangeEur(exact, 2, cv);
      expect(r.typical).toBeGreaterThan(0);
      expect(r.max).toBeGreaterThan(r.typical);
    }
  });

  it('a shorter CV costs less, never more than the capped one', () => {
    const short = estimateDossierCostEur(client, 3, 2000);
    const capped = estimateDossierCostEur(client, 3);
    const huge = estimateDossierCostEur(client, 3, 10_000_000);
    expect(short).toBeLessThan(capped);
    expect(huge).toBe(capped);
  });
});
