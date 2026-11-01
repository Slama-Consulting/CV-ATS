// Search orchestrator: pure logic, no UI, no user-visible text.
// Engine sources are read in one call, link sources are pasted one at a time, everything is
// scored by local rules, and the best listings get an AI report when a key is present.
// Listing text is untrusted: it is only forwarded as data here, never put in a prompt by this file.
import type { AiClient } from '../ai/client';
import type { SearchSceneEvent } from '../scene/searchEvents';
import { AiError, type AiErrorKind, type Lang } from '../types';
import type { runEngineSearch } from './engineClient';
import { MAX_PASTE_CHARS, PASTE_MAX_TOKENS, parsePastedResults, parseSingleOffer } from './parsePaste';
import type { EngineEvent } from './protocol';
import { buildReport, estimateReportCostEur } from './report';
import { dedupe, scoreListing } from './rules';
import type { LinkSource } from './sources';
import type { Listing, ScoredListing, SearchProfile } from './types';

export type SourceErrorReason = 'blocked' | 'timeout' | 'changed' | 'forbidden' | 'parse_failed';

export interface OrchestratorDeps {
  /** Absent => link/paste mode only. */
  engine?: { sources: { id: string; label: string }[]; run: typeof runEngineSearch };
  /** Absent => no AI: local parsing and rules only, no reports. */
  client?: AiClient;
  /** The UI supplies the pasted text; null = the user skipped this source. */
  askPaste(sourceId: string, signal: AbortSignal): Promise<string | null>;
  /** DEFAULT_SOURCES + custom sources, to resolve kinds. */
  catalogue: readonly LinkSource[];
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  minStepMs?: number;
  lang: Lang;
}

export interface SearchInput {
  profile: SearchProfile;
  cvText: string;
}

export interface SearchResult {
  listings: ScoredListing[];
  sourceErrors: { sourceId: string; reason: SourceErrorReason }[];
  pasteSkipped: string[];
  reportErrors: { listingId: string; kind: AiErrorKind }[];
}

const DEFAULT_MIN_STEP_MS = 600;
const REPORT_CONCURRENCY = 2;
/** A pasted page normally yields about this many output tokens. */
const PASTE_TYPICAL_OUT_TOKENS = 1500;

/** Default pause: a real timer that resolves early when the signal aborts. */
function realSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Resolves/rejects like `p`, but rejects with the signal's reason as soon as the signal aborts. */
function raceAbort<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    p.catch(() => {});
    return Promise.reject(signal.reason);
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

export async function runSearch(
  deps: OrchestratorDeps,
  input: SearchInput,
  emit: (e: SearchSceneEvent) => void,
  signal: AbortSignal,
): Promise<SearchResult> {
  signal.throwIfAborted(); // nothing is called, nothing is emitted

  const { profile, cvText } = input;
  const { client } = deps;
  const sleep = deps.sleep ?? realSleep;
  const minStepMs = deps.minStepMs ?? DEFAULT_MIN_STEP_MS;

  const sourceErrors: SearchResult['sourceErrors'] = [];
  const pasteSkipped: string[] = [];
  const reportErrors: SearchResult['reportErrors'] = [];
  const collected: Listing[] = [];

  // Link to the engine call: aborted by the caller's signal, or by us when the UI keeps throwing.
  const engineCtl = new AbortController();
  const onOuterAbort = (): void => engineCtl.abort(signal.reason);
  signal.addEventListener('abort', onOuterAbort, { once: true });

  let emitFailures = 0;
  const safeEmit = (e: SearchSceneEvent): void => {
    if (signal.aborted) return; // no event after the abort
    try {
      emit(e);
    } catch {
      emitFailures++;
      if (emitFailures > 1) engineCtl.abort(new Error('emit_failed'));
    }
  };
  const check = (): void => signal.throwIfAborted();

  try {
    // ---- 1. resolve the chosen sources
    const engineIds = new Set(deps.engine?.sources.map((s) => s.id) ?? []);
    const engineSourceIds: string[] = [];
    const pasteSourceIds: string[] = [];
    const seenIds = new Set<string>();
    for (const id of profile.sourceIds) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const source = deps.catalogue.find((s) => s.id === id);
      if (!source) continue; // unknown id: ignored
      if (source.kind === 'engine' && engineIds.has(id)) engineSourceIds.push(id);
      else pasteSourceIds.push(id);
    }

    // ---- 2. the engine, one call
    if (deps.engine && engineSourceIds.length > 0) {
      const finished = new Set<string>(); // sources with a source_done / source_error
      const failEngineSources = (): void => {
        for (const sourceId of engineSourceIds) {
          if (finished.has(sourceId)) continue;
          finished.add(sourceId);
          sourceErrors.push({ sourceId, reason: 'timeout' });
          safeEmit({ type: 'source_error', sourceId, reason: 'timeout' });
        }
      };
      const onEvent = (e: EngineEvent): void => {
        if (e.type === 'listing') collected.push(e.listing);
        else if (e.type === 'source_done' || e.type === 'source_error') {
          // A source ends once: a repeated terminal event is dropped (no duplicate error, no double count).
          if (finished.has(e.sourceId)) return;
          finished.add(e.sourceId);
        }
        if (e.type === 'source_error') {
          sourceErrors.push({ sourceId: e.sourceId, reason: e.reason });
        }
        // The engine's own `done` is not forwarded: the paste sources are still to come,
        // and the scene's `done` means the whole search is over (emitted once, at the end).
        if (e.type !== 'done') safeEmit(e);
      };
      let outcome: Awaited<ReturnType<typeof runEngineSearch>> | 'rejected';
      try {
        outcome = await raceAbort(
          deps.engine.run(
            { titles: profile.titles, sourceIds: engineSourceIds, maxPerSource: profile.maxPerSource, zone: profile.zone },
            onEvent,
            engineCtl.signal,
          ),
          signal,
        );
      } catch {
        // Typed engine errors (token missing, HTTP 409...) carry no user text here: the UI shows the source error.
        check();
        outcome = 'rejected';
      }
      check();
      // 'ended', a rejection, or the engine stopped by us (emit kept throwing): honest timeout.
      if (outcome !== 'done') failEngineSources();
    }

    // ---- 3. the paste sources, one at a time
    for (const sourceId of pasteSourceIds) {
      check();
      safeEmit({ type: 'links_waiting', sourceId });
      let text: string | null;
      try {
        text = await raceAbort(deps.askPaste(sourceId, signal), signal);
      } catch {
        check(); // an abort rejects; any other failure of the UI counts as "skipped"
        text = null;
      }
      check();
      if (text === null || typeof text !== 'string' || text.trim() === '') {
        pasteSkipped.push(sourceId);
        // Releases the links desk at once (otherwise the secretary waits there until the final done).
        safeEmit({ type: 'links_skipped', sourceId });
        continue;
      }
      safeEmit({ type: 'links_pasted', sourceId });
      const pasted: Listing[] = [];
      try {
        if (client) {
          pasted.push(...(await raceAbort(parsePastedResults(client, text, sourceId, signal), signal)));
        } else {
          const one = parseSingleOffer(text, sourceId);
          if (one) pasted.push(one);
        }
        // Shown on the links desk, which is still the active one.
        for (const listing of pasted) {
          collected.push(listing);
          safeEmit({ type: 'listing', listing });
        }
      } catch {
        check(); // an abort is not a parse failure
        sourceErrors.push({ sourceId, reason: 'parse_failed' });
        safeEmit({ type: 'source_error', sourceId, reason: 'parse_failed' });
      }
    }

    // ---- 4. scoring
    check();
    safeEmit({ type: 'scoring_started' });
    const kept = dedupe(collected);
    const listings: ScoredListing[] = kept.map((listing) => ({ listing, rule: scoreListing(listing, cvText, profile) }));
    // Titles are compared by code unit, not localeCompare: the order must not depend on the browser's locale.
    // Array.prototype.sort is stable: equal score and equal title keep their arrival order.
    listings.sort((a, b) => b.rule.score - a.rule.score || (a.listing.title < b.listing.title ? -1 : a.listing.title > b.listing.title ? 1 : 0));
    if (minStepMs > 0) await raceAbort(sleep(minStepMs, signal), signal);
    check();
    safeEmit({ type: 'scoring_done', count: listings.length });

    // ---- 5. reports (only with a key)
    if (client) {
      const targets = listings.slice(0, Math.max(0, profile.maxReports)).filter((s) => s.listing.description.trim() !== '');
      const failures = new Map<ScoredListing, AiErrorKind>();
      let next = 0;
      const worker = async (): Promise<void> => {
        while (next < targets.length) {
          if (signal.aborted) return;
          const item = targets[next++]!;
          try {
            item.report = await raceAbort(buildReport(client, cvText, item.listing, item.rule, profile, deps.lang, signal), signal);
          } catch (e) {
            if (signal.aborted) return;
            failures.set(item, e instanceof AiError ? e.kind : 'network');
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(REPORT_CONCURRENCY, targets.length) }, worker));
      check();
      for (const item of targets) {
        const kind = failures.get(item);
        if (kind) reportErrors.push({ listingId: item.listing.id, kind });
      }
    }

    check();
    safeEmit({ type: 'done' });
    return { listings, sourceErrors, pasteSkipped, reportErrors };
  } finally {
    signal.removeEventListener('abort', onOuterAbort);
    // Whatever way we leave, the engine call must not outlive the search.
    if (!engineCtl.signal.aborted) engineCtl.abort(new Error('search_over'));
  }
}

/**
 * Cost of a search in the API (local parsing and rules are free). `listings` does not drive the
 * estimate: scoring is local, the number of reports is given by `reports`.
 * `max` is a genuine ceiling (one paste = one request of PASTE_MAX_TOKENS, one report = the worst
 * case of estimateReportCostEur); `typical` is what a normal run costs.
 */
export function estimateSearchCostRangeEur(
  client: AiClient,
  p: { pasteSources: number; listings: number; reports: number; cvChars?: number },
): { typical: number; max: number } {
  const count = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
  const pastes = count(p.pasteSources);
  const reports = count(p.reports);
  const one = reports > 0 ? estimateReportCostEur(client, p.cvChars) : { typical: 0, max: 0 };
  return {
    typical: pastes * client.estimateCostEur(MAX_PASTE_CHARS, PASTE_TYPICAL_OUT_TOKENS) + reports * one.typical,
    max: pastes * client.estimateCostEur(MAX_PASTE_CHARS, PASTE_MAX_TOKENS) + reports * one.max,
  };
}

/** The ceiling of estimateSearchCostRangeEur. */
export function estimateSearchCostEur(
  client: AiClient,
  p: { pasteSources: number; listings: number; reports: number; cvChars?: number },
): number {
  return estimateSearchCostRangeEur(client, p).max;
}
