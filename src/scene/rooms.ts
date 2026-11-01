// Pure state machine of the hiring-floor scene: PipelineEvent -> SceneState.
// No DOM here; the renderer (src/ui/screens/scene.ts) diffs successive states.
import { t } from '../i18n';
import { ROOM_ORDER, type PipelineEvent } from '../pipeline/pipeline';
import { AI_ERROR_KINDS, type AiErrorKind, type RoomId } from '../types';

// Single source of truth: the pipeline's order (ruling R8).
export { ROOM_ORDER };

export type RoomStatus = 'idle' | 'active' | 'done' | 'needs_key' | 'error';
/** The three desks of the job search (src/scene/searchEvents.ts); RoomId itself is unchanged. */
export type SearchRoomId = 'search' | 'links' | 'scoring';
export const SEARCH_ROOMS: readonly SearchRoomId[] = ['search', 'links', 'scoring'];
export type SceneRoomId = RoomId | SearchRoomId;
export type SpotId = SceneRoomId | 'reception';
export type SourceErrorReason = 'blocked' | 'timeout' | 'changed' | 'forbidden' | 'parse_failed';

export interface RoomState {
  status: RoomStatus;
  /** Last MAX_LINES progress lines (untrusted text: render with textContent only). */
  lines: string[];
  findings: number;
  errorKind?: AiErrorKind;
  /** Search desk only: why the last source failed (source_error). */
  errorReason?: SourceErrorReason;
  /** Search desk only: sources that failed (successes are counted in `findings`). */
  errors?: number;
}

export interface SceneState {
  rooms: Record<SceneRoomId, RoomState>;
  secretaryAt: SpotId;
  active: SceneRoomId | null;
  /** The writer asked questions; the secretary waits at its door. */
  waitingAnswers: boolean;
  /** Search mode: a link was opened, the secretary waits for the user's paste. */
  waitingPaste: boolean;
  /** Number of rooms whose result went into the folder. */
  folder: number;
  done: boolean;
  /** finished carried a rewritten CV (false without key or on writer failure). */
  hasCv: boolean;
}

export const MAX_LINES = 6;

export function initialState(): SceneState {
  const rooms = {} as Record<SceneRoomId, RoomState>;
  for (const r of [...ROOM_ORDER, ...SEARCH_ROOMS]) rooms[r] = { status: 'idle', lines: [], findings: 0 };
  return {
    rooms,
    secretaryAt: 'reception',
    active: null,
    waitingAnswers: false,
    waitingPaste: false,
    folder: 0,
    done: false,
    hasCv: false,
  };
}

export function withRoom(s: SceneState, room: SceneRoomId, patch: Partial<RoomState>): SceneState {
  return { ...s, rooms: { ...s.rooms, [room]: { ...s.rooms[room], ...patch } } };
}

export function reduce(prev: SceneState, e: PipelineEvent): SceneState {
  const s: SceneState = { ...prev, waitingAnswers: false };
  switch (e.type) {
    case 'room_started': {
      let next = s;
      // A room left 'active' without a room_done (should not happen) is closed.
      if (s.active && s.active !== e.room && s.rooms[s.active].status === 'active') {
        next = withRoom(next, s.active, { status: 'done' });
      }
      next = withRoom(next, e.room, { status: 'active' });
      return { ...next, active: e.room, secretaryAt: e.room };
    }
    case 'room_progress': {
      const lines = [...s.rooms[e.room].lines, String(e.line)].slice(-MAX_LINES);
      return withRoom(s, e.room, { lines });
    }
    case 'room_done': {
      const needsKey = e.result.verdict === 'needs_key';
      const next = withRoom(s, e.room, {
        status: needsKey ? 'needs_key' : 'done',
        findings: e.result.findings.length,
      });
      return { ...next, folder: needsKey ? s.folder : s.folder + 1 };
    }
    case 'room_error':
      return withRoom(s, e.room, { status: 'error', errorKind: e.error.kind });
    case 'needs_answers':
      return { ...s, waitingAnswers: true, secretaryAt: 'writer' };
    case 'finished': {
      let next = s;
      for (const r of ROOM_ORDER) {
        if (next.rooms[r].status === 'active') next = withRoom(next, r, { status: 'done' });
      }
      return { ...next, active: null, secretaryAt: 'reception', done: true, hasCv: e.cv !== '' };
    }
    default:
      return prev;
  }
}

const ERROR_KINDS: readonly string[] = AI_ERROR_KINDS;

/** Short label of an error kind; unknown kinds fall back to the generic one. */
export function errorLabel(kind: string | undefined): string {
  return t(`scene.error.${kind && ERROR_KINDS.includes(kind) ? kind : 'bad_response'}`);
}

export function roomName(room: SpotId): string {
  return t(`scene.room.${room}`);
}

/** Text for the polite live region, or null when the event is not announced. */
export function announcement(e: PipelineEvent): string | null {
  switch (e.type) {
    case 'room_started':
      return t('scene.announce.active', { room: roomName(e.room) });
    case 'room_done':
      return t(e.result.verdict === 'needs_key' ? 'scene.announce.needsKey' : 'scene.announce.done', {
        room: roomName(e.room),
      });
    case 'room_error':
      return t('scene.announce.error', {
        room: roomName(e.room),
        reason: errorLabel(e.error.kind),
      });
    case 'needs_answers':
      return t('scene.announce.waiting');
    case 'finished':
      return t(e.cv !== '' ? 'scene.announce.finished' : 'scene.announce.finishedReport');
    default:
      return null;
  }
}
