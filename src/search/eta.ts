// Estimate of the time left before a search shows its results. Pure: events in, a
// duration out; the clock is passed in. It is an estimate built from typical durations,
// never a promise: a step that runs past its typical time is reported as an overrun
// instead of counting down below zero.
import type { SearchSceneEvent } from '../scene/searchEvents';

/** Typical durations (milliseconds). The engine's own ceiling is 90 s per site. */
export const ETA_TYPICAL = Object.freeze({
  engineSourceMs: 25_000,
  /** One pasted page read by the model. */
  pasteAiMs: 15_000,
  /** One pasted offer read locally. */
  pasteLocalMs: 300,
  scoringMs: 600,
  /** One AI report; two run at a time. */
  reportMs: 12_000,
  reportConcurrency: 2,
});

export interface EtaPlan {
  /** Sites the local engine will read. */
  engineSources: number;
  /** Ceiling of AI reports written at the end (0 without a key). */
  maxReports: number;
  hasKey: boolean;
}

export interface EtaReading {
  /** Estimated milliseconds left, the user's own waiting time excluded. */
  ms: number;
  /** The search is waiting for the user (a site to open or paste). */
  waiting: boolean;
  /** The current step has run past its typical duration. */
  overrun: boolean;
  done: boolean;
}

export class EtaTracker {
  private engineLeft: number;
  private engineStartedAt: number | undefined;
  private pasteStartedAt: number | undefined;
  private waitingOnUser = false;
  private listings = 0;
  private phase: 'sources' | 'scoring' | 'reports' | 'done' = 'sources';
  private phaseAt: number;
  private reports: number | undefined;

  constructor(
    private readonly plan: EtaPlan,
    now: number,
  ) {
    this.engineLeft = Math.max(0, Math.floor(plan.engineSources));
    this.phaseAt = now;
    if (this.engineLeft > 0) this.engineStartedAt = now;
  }

  handle(e: SearchSceneEvent, now: number): void {
    switch (e.type) {
      case 'source_started':
        this.engineStartedAt = now;
        break;
      case 'listing':
        this.listings++;
        break;
      case 'source_done':
      case 'source_error':
        if (this.pasteStartedAt !== undefined) this.pasteStartedAt = undefined;
        else if (this.engineLeft > 0) {
          this.engineLeft--;
          this.engineStartedAt = this.engineLeft > 0 ? now : undefined;
        }
        break;
      case 'links_waiting':
        this.pasteStartedAt = undefined;
        this.waitingOnUser = true;
        // The engine's part is over once the link sites are reached.
        this.engineLeft = 0;
        this.engineStartedAt = undefined;
        break;
      case 'links_pasted':
        this.waitingOnUser = false;
        this.pasteStartedAt = now;
        break;
      case 'links_skipped':
        this.waitingOnUser = false;
        this.pasteStartedAt = undefined;
        break;
      case 'scoring_started':
        this.waitingOnUser = false;
        this.pasteStartedAt = undefined;
        this.engineLeft = 0;
        this.phase = 'scoring';
        this.phaseAt = now;
        break;
      case 'scoring_done':
        this.phase = 'reports';
        this.phaseAt = now;
        this.reports = this.plan.hasKey ? Math.min(Math.max(0, this.plan.maxReports), Math.max(0, e.count)) : 0;
        break;
      case 'done':
        this.phase = 'done';
        break;
    }
  }

  private reportsMs(count: number): number {
    return Math.ceil(count / ETA_TYPICAL.reportConcurrency) * ETA_TYPICAL.reportMs;
  }

  read(now: number): EtaReading {
    if (this.phase === 'done') return { ms: 0, waiting: false, overrun: false, done: true };
    let ms = 0;
    let overrun = false;
    /** Time left of a running step: its typical duration minus what it already took. */
    const running = (typical: number, since: number): number => {
      const left = typical - (now - since);
      if (left <= 0) overrun = true;
      return Math.max(0, left);
    };

    if (this.phase === 'sources') {
      if (this.engineLeft > 0) {
        ms += (this.engineLeft - 1) * ETA_TYPICAL.engineSourceMs;
        ms += running(ETA_TYPICAL.engineSourceMs, this.engineStartedAt ?? now);
      }
      if (this.pasteStartedAt !== undefined) {
        ms += running(this.plan.hasKey ? ETA_TYPICAL.pasteAiMs : ETA_TYPICAL.pasteLocalMs, this.pasteStartedAt);
      }
      ms += ETA_TYPICAL.scoringMs;
      // Reports are written for the best offers only: none found so far means none to write,
      // unless the engine is still reading.
      const expected = this.plan.hasKey ? (this.engineLeft > 0 ? this.plan.maxReports : Math.min(this.plan.maxReports, this.listings)) : 0;
      ms += this.reportsMs(expected);
    } else if (this.phase === 'scoring') {
      ms += running(ETA_TYPICAL.scoringMs, this.phaseAt);
      ms += this.reportsMs(this.plan.hasKey ? Math.min(this.plan.maxReports, this.listings) : 0);
    } else {
      const total = this.reportsMs(this.reports ?? 0);
      if (total > 0) ms += running(total, this.phaseAt);
    }
    return { ms, waiting: this.waitingOnUser, overrun: overrun && !this.waitingOnUser, done: false };
  }
}
