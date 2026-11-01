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

export type SearchSceneEvent =
  | EngineEvent
  | { type: 'links_waiting'; sourceId: string }
  | { type: 'links_pasted'; sourceId: string }
  | { type: 'scoring_started' }
  | { type: 'scoring_done'; count: number };

/** A listing title longer than this is cut for display (the full title stays in the offer list). */
export const MAX_TITLE_CHARS = 160;

const REASONS: readonly string[] = ['blocked', 'timeout', 'changed', 'forbidden'] satisfies SourceErrorReason[];

/** Catalogue label of a source; an unknown id is shown as its own text. */
export function sourceLabel(sourceId: string): string {
  const id = String(sourceId);
  return DEFAULT_SOURCES.find((s) => s.id === id)?.label ?? id;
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
  // waitingPaste survives every event except links_pasted and done (a source can report meanwhile).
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
      const next = withRoom(s, 'search', { status: 'error', errorReason: reason, errors: (s.rooms.search.errors ?? 0) + 1 });
      return addLine(next, 'search', t('scene.search.line.error', { source: sourceLabel(e.sourceId), reason: sourceErrorLabel(e.reason) }));
    }
    case 'links_waiting': {
      const next = activate(s, 'links');
      return { ...addLine(next, 'links', t('scene.search.line.links', { source: sourceLabel(e.sourceId) })), waitingPaste: true };
    }
    case 'links_pasted': {
      const next = addLine(withRoom(s, 'links', { status: 'done' }), 'links', t('scene.search.line.pasted', { source: sourceLabel(e.sourceId) }));
      return { ...next, folder: s.folder + 1, waitingPaste: false };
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
      const ok = next.rooms.search.findings;
      const errors = next.rooms.search.errors ?? 0;
      if (ok + errors > 0) next = withRoom(next, 'search', { status: ok > 0 ? 'done' : 'error' });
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
