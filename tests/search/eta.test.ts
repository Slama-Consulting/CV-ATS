import { describe, expect, it } from 'vitest';
import { ETA_TYPICAL, EtaTracker } from '../../src/search/eta';

const T = ETA_TYPICAL;

describe('EtaTracker', () => {
  it('starts with the engine sites, the scoring and no report without a key', () => {
    const eta = new EtaTracker({ engineSources: 2, maxReports: 10, hasKey: false }, 0);
    expect(eta.read(0)).toEqual({ ms: 2 * T.engineSourceMs + T.scoringMs, waiting: false, overrun: false, done: false });
  });

  it('counts the reports with a key, two at a time', () => {
    const eta = new EtaTracker({ engineSources: 1, maxReports: 5, hasKey: true }, 0);
    expect(eta.read(0).ms).toBe(T.engineSourceMs + T.scoringMs + 3 * T.reportMs);
  });

  it('counts down while a site is read, and never below zero', () => {
    const eta = new EtaTracker({ engineSources: 1, maxReports: 0, hasKey: false }, 0);
    eta.handle({ type: 'source_started', sourceId: 'free-work' }, 1000);
    expect(eta.read(11_000).ms).toBe(T.engineSourceMs - 10_000 + T.scoringMs);
    const late = eta.read(1000 + T.engineSourceMs + 5000);
    expect(late.ms).toBe(T.scoringMs);
    expect(late.overrun).toBe(true);
  });

  it('drops a site as soon as it is done or failed', () => {
    const eta = new EtaTracker({ engineSources: 2, maxReports: 0, hasKey: false }, 0);
    eta.handle({ type: 'source_done', sourceId: 'free-work', count: 3 }, 4000);
    expect(eta.read(4000).ms).toBe(T.engineSourceMs + T.scoringMs);
    eta.handle({ type: 'source_error', sourceId: 'codeur', reason: 'blocked' }, 6000);
    expect(eta.read(6000).ms).toBe(T.scoringMs);
  });

  it('says it is waiting for the user at a site to open, without counting that wait', () => {
    const eta = new EtaTracker({ engineSources: 1, maxReports: 0, hasKey: false }, 0);
    eta.handle({ type: 'links_waiting', sourceId: 'apec' }, 2000);
    expect(eta.read(60_000)).toEqual({ ms: T.scoringMs, waiting: true, overrun: false, done: false });
    eta.handle({ type: 'links_skipped', sourceId: 'apec' }, 61_000);
    expect(eta.read(61_000).waiting).toBe(false);
  });

  it('adds the reading of a pasted page, then removes it', () => {
    const eta = new EtaTracker({ engineSources: 0, maxReports: 0, hasKey: true }, 0);
    eta.handle({ type: 'links_waiting', sourceId: 'apec' }, 0);
    eta.handle({ type: 'links_pasted', sourceId: 'apec' }, 1000);
    expect(eta.read(1000).ms).toBe(T.pasteAiMs + T.scoringMs);
    eta.handle({ type: 'source_error', sourceId: 'apec', reason: 'parse_failed' }, 3000);
    expect(eta.read(3000).ms).toBe(T.scoringMs);
  });

  it('sizes the reports on the offers really kept', () => {
    const eta = new EtaTracker({ engineSources: 0, maxReports: 10, hasKey: true }, 0);
    eta.handle({ type: 'scoring_started' }, 0);
    eta.handle({ type: 'scoring_done', count: 3 }, 600);
    expect(eta.read(600).ms).toBe(2 * T.reportMs);
    expect(eta.read(600 + T.reportMs).ms).toBe(T.reportMs);
    eta.handle({ type: 'done' }, 30_000);
    expect(eta.read(30_000)).toEqual({ ms: 0, waiting: false, overrun: false, done: true });
  });
});
