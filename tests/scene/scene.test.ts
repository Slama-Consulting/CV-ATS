// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gsap } from 'gsap';
import { AiError, type RoomId } from '../../src/types';
import type { PipelineEvent } from '../../src/pipeline/pipeline';
import { ROOM_ORDER as PIPELINE_ORDER } from '../../src/pipeline/pipeline';
import { setLang } from '../../src/i18n';
import {
  MAX_LINES,
  ROOM_ORDER,
  announcement,
  initialState,
  reduce,
  type SceneState,
} from '../../src/scene/rooms';
import { computeViewBox, FULL_VIEW } from '../../src/scene/camera';
import { SPOTS } from '../../src/scene/floorplan';
import { facingFor } from '../../src/scene/secretary';
import { createScene, mountScene } from '../../src/ui/screens/scene';
import type { ScoreResult } from '../../src/core/score';

const score = { kind: 'partial', total: 40, outOf: 60 } as unknown as ScoreResult;

function run(events: PipelineEvent[], from: SceneState = initialState()): SceneState {
  return events.reduce(reduce, from);
}

const started = (room: RoomId): PipelineEvent => ({ type: 'room_started', room });
const done = (room: RoomId, verdict = 'ok'): PipelineEvent => ({
  type: 'room_done',
  room,
  result: { room, verdict, findings: [] },
});
const progress = (room: RoomId, line: string): PipelineEvent => ({ type: 'room_progress', room, line });
const finished = (cv = 'new cv'): PipelineEvent => ({ type: 'finished', score, before: score, cv });

describe('rooms state machine', () => {
  it('re-exports the pipeline ROOM_ORDER (single source of truth)', () => {
    expect(ROOM_ORDER).toBe(PIPELINE_ORDER);
  });

  it('starts with the secretary at reception and every room idle', () => {
    const s = initialState();
    expect(s.secretaryAt).toBe('reception');
    expect(s.active).toBeNull();
    for (const r of ROOM_ORDER) expect(s.rooms[r].status).toBe('idle');
  });

  it('moves the secretary room to room along the event sequence', () => {
    let s = run([started('ats')]);
    expect(s.secretaryAt).toBe('ats');
    expect(s.rooms.ats.status).toBe('active');
    s = run([progress('ats', 'missing keyword: Python'), done('ats'), started('recruiter')], s);
    expect(s.secretaryAt).toBe('recruiter');
    expect(s.rooms.ats.status).toBe('done');
    expect(s.rooms.recruiter.status).toBe('active');
    expect(s.active).toBe('recruiter');
    expect(s.folder).toBe(1);
  });

  it('room_error marks the room as error and the next room_started still works', () => {
    const err: PipelineEvent = { type: 'room_error', room: 'recruiter', error: new AiError('network') };
    let s = run([started('ats'), done('ats'), started('recruiter'), err]);
    expect(s.rooms.recruiter.status).toBe('error');
    expect(s.rooms.recruiter.errorKind).toBe('network');
    s = reduce(s, started('managerCeo'));
    expect(s.secretaryAt).toBe('managerCeo');
    expect(s.rooms.managerCeo.status).toBe('active');
    expect(s.rooms.recruiter.status).toBe('error');
  });

  it("verdict 'needs_key' marks the room needs_key", () => {
    const s = run([started('recruiter'), done('recruiter', 'needs_key')]);
    expect(s.rooms.recruiter.status).toBe('needs_key');
    expect(s.folder).toBe(0);
  });

  it('needs_answers parks the secretary at the writer, waiting, then the next event clears it', () => {
    let s = run([started('writer'), { type: 'needs_answers', questions: [{ id: 'q1', question: '?' }] }]);
    expect(s.waitingAnswers).toBe(true);
    expect(s.secretaryAt).toBe('writer');
    s = reduce(s, done('writer'));
    expect(s.waitingAnswers).toBe(false);
  });

  it('finished sends the secretary back to reception and sets done', () => {
    const s = run([started('writer'), done('writer'), finished()]);
    expect(s.secretaryAt).toBe('reception');
    expect(s.done).toBe(true);
    expect(s.hasCv).toBe(true);
    expect(s.active).toBeNull();
    expect(run([finished('')]).hasCv).toBe(false);
  });

  it('caps the progress buffer to the last N lines', () => {
    const events = Array.from({ length: MAX_LINES + 4 }, (_, i) => progress('ats', `line ${i}`));
    const s = run([started('ats'), ...events]);
    expect(MAX_LINES).toBe(6);
    expect(s.rooms.ats.lines).toHaveLength(MAX_LINES);
    expect(s.rooms.ats.lines[0]).toBe('line 4');
    expect(s.rooms.ats.lines.at(-1)).toBe(`line ${MAX_LINES + 3}`);
  });

  it('does not mutate the previous state', () => {
    const a = initialState();
    const b = reduce(a, started('ats'));
    expect(a.rooms.ats.status).toBe('idle');
    expect(a.secretaryAt).toBe('reception');
    expect(b).not.toBe(a);
  });

  it('announces an unknown error kind with the generic label, never the raw key', () => {
    setLang('fr');
    const odd = Object.assign(new AiError('network'), { kind: 'weird' }) as unknown as AiError;
    const msg = announcement({ type: 'room_error', room: 'ats', error: odd })!;
    expect(msg).not.toContain('scene.error');
    expect(msg).toContain('réponse illisible');
  });

  it('announces room changes in the current language', () => {
    setLang('fr');
    expect(announcement(started('recruiter'))).toBe('Recruteur : en cours');
    setLang('en');
    expect(announcement(started('recruiter'))).toBe('Recruiter: in progress');
    expect(announcement(progress('ats', 'x'))).toBeNull();
  });
});

describe('secretary facing', () => {
  it('mirrors when walking left, faces right when walking right, keeps facing on vertical moves', () => {
    expect(facingFor({ x: 400, y: 224 }, { x: 92, y: 224 })).toBe(' scale(-1 1)');
    expect(facingFor({ x: 92, y: 224 }, { x: 400, y: 224 })).toBe('');
    expect(facingFor({ x: 92, y: 290 }, { x: 92, y: 224 })).toBeNull();
  });
});

describe('camera', () => {
  it('shows the whole plan at 900 px and above', () => {
    expect(computeViewBox(1280, 700, { x: 100, y: 100 })).toEqual(FULL_VIEW);
  });

  it('zooms on the focus point on narrow screens and stays inside the plan', () => {
    const v = computeViewBox(375, 460, { x: SPOTS.reception.x, y: SPOTS.reception.y });
    expect(v.w).toBeLessThan(FULL_VIEW.w);
    expect(v.x).toBeGreaterThanOrEqual(FULL_VIEW.x);
    expect(v.y).toBeGreaterThanOrEqual(FULL_VIEW.y);
    expect(v.x + v.w).toBeLessThanOrEqual(FULL_VIEW.x + FULL_VIEW.w);
    expect(v.y + v.h).toBeLessThanOrEqual(FULL_VIEW.y + FULL_VIEW.h);
    // aspect ratio of the container is kept
    expect(v.w / v.h).toBeCloseTo(375 / 460, 1);
  });
});

type Mql = MediaQueryList & { listeners: Set<unknown> };
function stubMatchMedia(reduced: boolean, narrow = false) {
  const lists: Mql[] = [];
  const fn = vi.fn((query: string) => {
    const listeners = new Set<unknown>();
    const mql = {
      media: query,
      matches: query.includes('reduce') ? reduced : query.includes('max-width') ? narrow : false,
      listeners,
      onchange: null,
      addEventListener: vi.fn((_t: string, l: unknown) => listeners.add(l)),
      removeEventListener: vi.fn((_t: string, l: unknown) => listeners.delete(l)),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as unknown as Mql;
    lists.push(mql);
    return mql;
  });
  return { fn: fn as unknown as (q: string) => MediaQueryList, lists };
}

function translateOf(el: Element | null): { x: number; y: number } {
  const m = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\s*\)/.exec(el?.getAttribute('transform') ?? '');
  if (!m) throw new Error('no translate');
  return { x: Number(m[1]), y: Number(m[2]) };
}

describe('scene (DOM)', () => {
  let root: HTMLElement;
  beforeEach(() => {
    setLang('fr');
    root = document.createElement('div');
    document.body.appendChild(root);
  });
  afterEach(() => {
    root.remove();
    gsap.globalTimeline.clear();
  });

  it('mounts an accessible region with a polite live region announcing room changes', () => {
    const { fn } = stubMatchMedia(true);
    const scene = createScene(root, { matchMedia: fn });
    const region = root.querySelector('[role="region"]');
    expect(region?.getAttribute('aria-label')).toBeTruthy();
    const live = root.querySelector('[aria-live="polite"]');
    expect(live).not.toBeNull();
    scene.handle(started('recruiter'));
    expect(live?.textContent).toBe('Recruteur : en cours');
    expect(root.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    scene.destroy();
  });

  it('renders a hostile progress line as text, never as an element', () => {
    const { fn } = stubMatchMedia(true);
    const scene = createScene(root, { matchMedia: fn });
    const hostile = '<img src=x onerror=alert(1)>';
    scene.handle(started('ats'));
    scene.handle(progress('ats', hostile));
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain(hostile);
    expect(scene.state.rooms.ats.lines).toEqual([hostile]);
    scene.destroy();
  });

  it('moves the secretary instantly under prefers-reduced-motion', () => {
    const { fn } = stubMatchMedia(true);
    const scene = createScene(root, { matchMedia: fn });
    const sec = root.querySelector('[data-part="secretary"]');
    expect(translateOf(sec)).toEqual({ x: SPOTS.reception.x, y: SPOTS.reception.y });
    scene.handle(started('managerCeo'));
    expect(translateOf(sec)).toEqual({ x: SPOTS.managerCeo.x, y: SPOTS.managerCeo.y });
    expect(scene.state.secretaryAt).toBe('managerCeo');
    scene.destroy();
  });

  it('animates the secretary (not instant) when motion is allowed', () => {
    const { fn } = stubMatchMedia(false);
    const scene = createScene(root, { matchMedia: fn });
    const sec = root.querySelector('[data-part="secretary"]');
    scene.handle(started('managerCeo'));
    expect(translateOf(sec)).not.toEqual({ x: SPOTS.managerCeo.x, y: SPOTS.managerCeo.y });
    expect(gsap.globalTimeline.getChildren().length).toBeGreaterThan(0);
    scene.destroy();
  });

  it('greys needs_key rooms with a "clé requise" label and marks errors red with a label', () => {
    const { fn } = stubMatchMedia(true);
    const scene = createScene(root, { matchMedia: fn });
    scene.handle(started('recruiter'));
    scene.handle(done('recruiter', 'needs_key'));
    scene.handle(started('managerCeo'));
    scene.handle({ type: 'room_error', room: 'managerCeo', error: new AiError('rate_limit') });
    const rec = root.querySelector('[data-room="recruiter"]')!;
    expect(rec.classList.contains('is-needs_key')).toBe(true);
    expect(rec.textContent).toContain('clé requise');
    const man = root.querySelector('[data-room="managerCeo"]')!;
    expect(man.classList.contains('is-error')).toBe(true);
    expect(man.querySelector('[data-part="status"]')?.textContent).toBeTruthy();
    scene.handle(started('colleagueRival'));
    expect(scene.state.secretaryAt).toBe('colleagueRival');
    scene.destroy();
  });

  it('shows a question bubble on needs_answers and a ready badge on finished', () => {
    const { fn } = stubMatchMedia(true);
    const scene = createScene(root, { matchMedia: fn });
    scene.handle(started('writer'));
    scene.handle({ type: 'needs_answers', questions: [{ id: 'a', question: 'Q?' }] });
    const bubble = root.querySelector('[data-part="bubble"]')!;
    expect(bubble.getAttribute('visibility')).toBe('visible');
    scene.handle(done('writer'));
    expect(bubble.getAttribute('visibility')).toBe('hidden');
    scene.handle(finished());
    const badge = root.querySelector('[data-part="badge"]')!;
    expect(badge.getAttribute('visibility')).toBe('visible');
    expect(badge.textContent).toContain('CV prêt');
    expect(scene.state.done).toBe(true);
    scene.destroy();
  });

  it('destroy removes listeners, kills tweens and empties the root', () => {
    const { fn, lists } = stubMatchMedia(false);
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const scene = createScene(root, { matchMedia: fn });
    scene.handle(started('writer'));
    expect(gsap.globalTimeline.getChildren().length).toBeGreaterThan(0);
    scene.destroy();
    expect(gsap.globalTimeline.getChildren().length).toBe(0);
    for (const l of lists) expect(l.listeners.size).toBe(0);
    expect(removeSpy).toHaveBeenCalledWith('resize', expect.any(Function));
    expect(root.childElementCount).toBe(0);
    expect(() => scene.handle(started('ats'))).not.toThrow();
    removeSpy.mockRestore();
  });

  it('shows only the last 3 lines in the room ticker, without dropping them from state', () => {
    const { fn } = stubMatchMedia(true);
    const scene = createScene(root, { matchMedia: fn });
    scene.handle(started('ats'));
    for (let i = 0; i < 8; i++) scene.handle(progress('ats', `line ${i}`));
    const ps = [...root.querySelectorAll('[data-room="ats"] .scene-ticker p')];
    expect(ps.map((p) => p.textContent)).toEqual(['line 5', 'line 6', 'line 7']);
    expect(scene.state.rooms.ats.lines).toHaveLength(MAX_LINES);
    expect(root.textContent).not.toContain('line 1');
    scene.destroy();
  });

  it('the caption under the plan shows all retained lines (6) and is not a live region', () => {
    const { fn } = stubMatchMedia(true);
    const scene = createScene(root, { matchMedia: fn });
    scene.handle(started('ats'));
    for (let i = 0; i < 8; i++) scene.handle(progress('ats', `line ${i}`));
    const caption = root.querySelector('.scene__caption') as HTMLElement;
    const lis = [...caption.querySelectorAll('.scene__caption-lines li')].map((li) => li.textContent);
    expect(lis).toEqual(['line 2', 'line 3', 'line 4', 'line 5', 'line 6', 'line 7']);
    expect(lis).toHaveLength(MAX_LINES);
    // One polite live region only (room changes); the caption never announces.
    expect(caption.closest('[aria-live]')).toBeNull();
    expect(caption.querySelector('[aria-live]')).toBeNull();
    expect(root.querySelectorAll('[aria-live]')).toHaveLength(1);
    scene.destroy();
  });

  it('mounting twice on the same root keeps one scene and leaks no listeners', () => {
    const first = stubMatchMedia(false);
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const a = createScene(root, { matchMedia: first.fn });
    a.handle(started('writer'));
    const second = stubMatchMedia(false);
    const b = mountScene(root, undefined, { matchMedia: second.fn });
    expect(root.querySelectorAll('section.scene')).toHaveLength(1);
    for (const l of first.lists) expect(l.listeners.size).toBe(0);
    const resizeAdds = add.mock.calls.filter((c) => c[0] === 'resize').length;
    const resizeRemoves = remove.mock.calls.filter((c) => c[0] === 'resize').length;
    expect(resizeAdds - resizeRemoves).toBe(1);
    b.destroy();
    expect(root.childElementCount).toBe(0);
    for (const l of second.lists) expect(l.listeners.size).toBe(0);
    add.mockRestore();
    remove.mockRestore();
  });

  it('mountScene returns the scene and calls onReady with it', () => {
    const { fn } = stubMatchMedia(true);
    const onReady = vi.fn();
    const scene = mountScene(root, onReady, { matchMedia: fn });
    expect(onReady).toHaveBeenCalledWith(scene);
    expect(scene.state.secretaryAt).toBe('reception');
    scene.destroy();
  });
});
