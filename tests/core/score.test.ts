import { describe, it, expect } from 'vitest';
import { computeScore } from '../../src/core/score';

describe('computeScore', () => {
  it('full perfect = 100', () => {
    const r = computeScore(30, 30, 40);
    expect(r.total).toBe(100);
    expect(r.kind).toBe('full');
    expect(r.parts).toEqual({ ats: 30, keywords: 30, reviewers: 40 });
  });
  it('partial perfect = 100', () => {
    const r = computeScore(30, 30);
    expect(r.total).toBe(100);
    expect(r.kind).toBe('partial');
    expect(r.parts.reviewers).toBeUndefined();
  });
  it('partial 15+15 = 50', () => {
    const r = computeScore(15, 15);
    expect(r.total).toBe(50);
    expect(r.kind).toBe('partial');
  });
  it('partial rounds', () => {
    expect(computeScore(10, 10).total).toBe(33);
  });
  it('clamps out-of-range values', () => {
    const r = computeScore(99, -5, 500);
    expect(r.parts).toEqual({ ats: 30, keywords: 0, reviewers: 40 });
    expect(r.total).toBe(70);
  });
  it('NaN and Infinity are safe', () => {
    const r = computeScore(NaN, Infinity, NaN);
    expect(Number.isNaN(r.total)).toBe(false);
    expect(r.parts).toEqual({ ats: 0, keywords: 30, reviewers: 0 });
    expect(r.total).toBe(30);
    expect(computeScore(NaN, NaN).total).toBe(0);
  });
  it('reviewers 0 is a real value: full, not partial', () => {
    const r = computeScore(30, 30, 0);
    expect(r.kind).toBe('full');
    expect(r.total).toBe(60);
  });
});
