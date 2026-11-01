// Search mode of the hiring floor: real search events -> SceneState (pure, no DOM).
// Events come from real sources only: the local engine (EngineEvent) and the user
// (a link opened, results pasted), plus the scoring step. No fake progress.
// Listing titles and unknown source ids are untrusted text: the renderer uses textContent.
import { t } from '../i18n';
import type { EngineEvent } from '../search/protocol';
import { DEFAULT_SOURCES } from '../search/sources';
import {
  MAX_LINES,
  withRoom,
  type SceneRoomId,
  type SceneState,
  type SearchRoomId,
  type SourceErrorReason,
} from './rooms';

/** What a source error can say: the engine's reasons plus a paste that could not be read. */
export type SceneSourceErrorReason = Extract<EngineEvent, { type: 'source_error' }>['reason'] | 'parse_failed';

export type SearchSceneEvent =
  | Exclude<EngineEvent, { type: 'source_error' }>
  | { type: 'source_error'; sourceId: string; reason: SceneSourceErrorReason }
  | { type: 'links_waiting'; sourceId: string }
  | { type: 'links_pasted'; sourceId: string }
  /** The user skipped this source (or pasted nothing): not an error, nothing was read. */
  | { type: 'links_skipped'; sourceId: string }
  | { type: 'scoring_started' }
  | { type: 'scoring_done'; count: number };

/** A listing title longer than this is cut for display (the full title stays in the offer list). */
export const MAX_TITLE_CHARS = 160;

const REASONS: readonly string[] = ['blocked', 'timeout', 'changed', 'forbidden', 'parse_failed'] satisfies SourceErrorReason[];

/** Resolves labels the default catalogue does not know (custom sites); undefined = unknown. */
export type SourceLabelResolver = (sourceId: string) => string | undefined;

let defaultResolver: SourceLabelResolver | undefined;

/**
 * The screen sets the resolver of the running search (catalogue incl. custom sources) and clears it
 * afterwards. A setter rather than an extra reduce argument: `events.reduce(reduceSearch, s)` would
 * pass the array index in that position.
 */
export function setSourceLabelResolver(resolver: SourceLabelResolver | undefined): void {
  defaultResolver = resolver;
}

/** Label of a source: the resolver first, then the default catalogue; an unknown id is shown as its own text. */
export function sourceLabel(sourceId: string, resolver: SourceLabelResolver | undefined = defaultResolver): string {
  const id = String(sourceId);
  return resolver?.(id) ?? DEFAULT_SOURCES.find((s) => s.id === id)?.label ?? id;
}

/** Short label of a source error; an unknown reason gets the generic label. */
export function sourceErrorLabel(reason: string | undefined): string {
  return t(`scene.search.error.${reason && REASONS.includes(reason) ? reason : 'unknown'}`);
}

function capTitle(title: unknown): string {
  const s = String(title ?? '');
  // Count code points so a surrogate pair is never split.
  const cps = [...s];
  return cps.length > MAX_TITLE_CHARS ? `${cps.slice(0, MAX_TITLE_CHARS - 1).join('')}…` : s;
}

function addLine(s: SceneState, room: SceneRoomId, line: string): SceneState {
  return withRoom(s, room, { lines: [...s.rooms[room].lines, line].slice(-MAX_LINES) });
}

/**
 * Activates `room`, closing a previous desk left active. While a paste is pending the
 * links desk stays open and the secretary keeps waiting at it (only the desk lights up).
 */
function activate(s: SceneState, room: SearchRoomId): SceneState {
  let next = s;
  const pendingLinks = s.waitingPaste && s.active === 'links';
  if (s.active && s.active !== room && s.rooms[s.active].status === 'active' && !pendingLinks) {
    next = withRoom(next, s.active, { status: 'done' });
  }
  next = withRoom(next, room, { status: 'active', errorReason: undefined });
  const holdAtLinks = s.waitingPaste && room !== 'links';
  return { ...next, active: room, secretaryAt: holdAtLinks ? s.secretaryAt : room };
}

export function reduceSearch(prev: SceneState, e: SearchSceneEvent): SceneState {
  // waitingPaste survives every event except links_pasted, links_skipped and done (a source can report meanwhile).
  const s: SceneState = { ...prev };
  switch (e.type) {
    case 'source_started': {
      const next = activate(s, 'search');
      return addLine(next, 'search', t('scene.search.line.source', { source: sourceLabel(e.sourceId) }));
    }
    case 'listing': {
      // While the user pastes, the listings land on the links desk; otherwise on the search desk.
      const room: SearchRoomId = s.active === 'links' ? 'links' : 'search';
      return addLine(s, room, capTitle(e.listing?.title));
    }
    case 'source_done': {
      // Engine results always count on the search desk, even while the links desk is active.
      const next = addLine(
        withRoom(s, 'search', { status: 'done', findings: s.rooms.search.findings + 1 }),
        'search',
        t('scene.search.line.done', { source: sourceLabel(e.sourceId), count: Number(e.count) || 0 }),
      );
      return { ...next, folder: s.folder + 1 };
    }
    case 'source_error': {
      const reason = REASONS.includes(e.reason) ? (e.reason as SourceErrorReason) : undefined;
      if (e.reason === 'parse_failed') {
        // The paste desk failed, not the search desk: it turns red with the reason, and the failure
        // is counted once on the search desk so the final verdict can say "n source(s) failed".
        const links = s.rooms.links;
        const next = withRoom(s, 'links', { status: 'error', errorReason: 'parse_failed', errors: (links.errors ?? 0) + 1 });
        const counted = withRoom(next, 'search', { errors: (s.rooms.search.errors ?? 0) + 1 });
        return addLine(counted, 'links', t('scene.search.line.error', { source: sourceLabel(e.sourceId), reason: sourceErrorLabel(e.reason) }));
      }
      const next = withRoom(s, 'search', { status: 'error', errorReason: reason, errors: (s.rooms.search.errors ?? 0) + 1 });
      return addLine(next, 'search', t('scene.search.line.error', { source: sourceLabel(e.sourceId), reason: sourceErrorLabel(e.reason) }));
    }
    case 'links_waiting': {
      const next = activate(s, 'links');
      return { ...addLine(next, 'links', t('scene.search.line.links', { source: sourceLabel(e.sourceId) })), waitingPaste: true };
    }
    case 'links_pasted': {
      const next = addLine(withRoom(s, 'links', { status: 'done', findings: s.rooms.links.findings + 1 }), 'links', t('scene.search.line.pasted', { source: sourceLabel(e.sourceId) }));
      return { ...next, folder: s.folder + 1, waitingPaste: false };
    }
    case 'links_skipped': {
      // Released, not failed: no finding, no error, no folder; the secretary stops waiting.
      const released = s.rooms.links.status === 'active' ? withRoom(s, 'links', { status: 'done' }) : s;
      const next = addLine(released, 'links', t('scene.search.line.skipped', { source: sourceLabel(e.sourceId) }));
      return { ...next, waitingPaste: false };
    }
    case 'scoring_started':
      return activate(s, 'scoring');
    case 'scoring_done':
      return addLine(withRoom(s, 'scoring', { status: 'done' }), 'scoring', t('scene.search.line.scored', { count: Number(e.count) || 0 }));
    case 'done': {
      let next = s;
      for (const r of Object.keys(next.rooms) as SceneRoomId[]) {
        if (next.rooms[r].status === 'active') next = withRoom(next, r, { status: 'done' });
      }
      // Final verdict of the search desk: done if any source succeeded, error only if all failed.
      // Pastes that were read count as successes (a pasted source = links_pasted without a parse_failed).
      const engineOk = next.rooms.search.findings;
      const errors = next.rooms.search.errors ?? 0;
      const pasteOk = Math.max(0, next.rooms.links.findings - (next.rooms.links.errors ?? 0));
      const ok = engineOk + pasteOk;
      if (engineOk + errors > 0) {
        next = withRoom(next, 'search', { status: ok > 0 ? 'done' : 'error', ...(errors > 0 && { findings: ok }) });
      }
      return { ...next, active: null, secretaryAt: 'reception', done: true, hasCv: false, waitingPaste: false };
    }
    default:
      return prev;
  }
}

/** Text for the polite live region, or null when the event is not announced. */
export function searchAnnouncement(e: SearchSceneEvent): string | null {
  switch (e.type) {
    case 'source_started':
      return t('scene.search.announce.started', { source: sourceLabel(e.sourceId) });
    case 'source_done':
      return t('scene.search.announce.done', { source: sourceLabel(e.sourceId), count: Number(e.count) || 0 });
    case 'source_error':
      return t('scene.search.announce.error', { source: sourceLabel(e.sourceId), reason: sourceErrorLabel(e.reason) });
    case 'links_waiting':
      return t('scene.search.announce.links', { source: sourceLabel(e.sourceId) });
    case 'links_pasted':
      return t('scene.search.announce.pasted', { source: sourceLabel(e.sourceId) });
    case 'links_skipped':
      return t('scene.search.announce.skipped', { source: sourceLabel(e.sourceId) });
    case 'scoring_started':
      return t('scene.search.announce.scoring');
    case 'scoring_done':
      return t('scene.search.announce.scored', { count: Number(e.count) || 0 });
    case 'done':
      return t('scene.search.announce.finished');
    default:
      // 'listing' is shown in the ticker and caption, not announced (too chatty).
      return null;
  }
}
