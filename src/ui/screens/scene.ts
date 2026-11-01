// Scene screen: mounts the animated hiring floor and maps PipelineEvents onto it.
// All event text (progress lines, error messages) is untrusted: textContent only.
import { gsap } from 'gsap';
import '../../scene/scene.css';
import { t } from '../../i18n';
import type { PipelineEvent } from '../../pipeline/pipeline';
import type { RoomId } from '../../types';
import { createCamera } from '../../scene/camera';
import {
  BADGE_AT,
  CANDIDATE,
  SPOTS,
  WAIT_POINT,
  buildFloorPlan,
  roomRect,
  setPill,
  type FloorPlan,
} from '../../scene/floorplan';
import {
  MAX_LINES,
  ROOM_ORDER,
  announcement,
  errorLabel,
  initialState,
  reduce,
  roomName,
  type RoomState,
  type SceneState,
} from '../../scene/rooms';
import { createSecretary } from '../../scene/secretary';

export interface Scene {
  handle(e: PipelineEvent): void;
  destroy(): void;
  readonly state: SceneState;
}

export interface SceneOptions {
  /** Injectable for tests; defaults to window.matchMedia. */
  matchMedia?: (query: string) => MediaQueryList;
}

const REDUCED_Q = '(prefers-reduced-motion: reduce)';
const NARROW_Q = '(max-width: 899.98px)';
/** The caption (not live: the room change is announced once by the live region) shows every retained line. */
const CAPTION_LINES = MAX_LINES;
/** Lines drawn inside the room (state keeps MAX_LINES; the caption shows its own). */
export const TICKER_LINES = 3;
const mounted = new WeakMap<HTMLElement, Scene>();
let uidCounter = 0;

function fallbackMatchMedia(query: string): MediaQueryList {
  return {
    media: query,
    matches: false,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  } as MediaQueryList;
}

function defaultMatchMedia(): (q: string) => MediaQueryList {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? (q) => window.matchMedia(q)
    : fallbackMatchMedia;
}

function renderTicker(box: HTMLElement, next: RoomState): void {
  const doc = box.ownerDocument;
  // One progress event appends one line: the newest slides in.
  const shown = next.lines.slice(-TICKER_LINES);
  box.replaceChildren(
    ...shown.map((line, i) => {
      const p = doc.createElement('p');
      p.textContent = line;
      if (i === shown.length - 1) p.className = 'is-new';
      return p;
    }),
  );
}

function renderStatus(view: FloorPlan['rooms'][RoomId], room: RoomId, s: RoomState): void {
  const cx = roomRect(room).x + roomRect(room).w / 2;
  if (s.status === 'needs_key') setPill(view.statusBg, view.statusText, t('scene.needsKey'), cx, 8);
  else if (s.status === 'error') setPill(view.statusBg, view.statusText, errorLabel(s.errorKind), cx, 8);
  else view.statusText.textContent = '';
}

export function createScene(root: HTMLElement, opts: SceneOptions = {}): Scene {
  // One scene per root: a second mount replaces the first cleanly.
  mounted.get(root)?.destroy();
  const doc = root.ownerDocument;
  const mm = opts.matchMedia ?? defaultMatchMedia();
  const reducedMql = mm(REDUCED_Q);
  const narrowMql = mm(NARROW_Q);
  let reduced = reducedMql.matches;
  const isReduced = () => reduced;

  const section = doc.createElement('section');
  section.className = 'scene';
  section.setAttribute('role', 'region');
  section.setAttribute('aria-label', t('scene.label'));
  section.classList.toggle('is-reduced', reduced);
  section.classList.toggle('is-narrow', narrowMql.matches);

  const stage = doc.createElement('div');
  stage.className = 'scene__stage';
  const plan = buildFloorPlan(doc, `sc${++uidCounter}`, t);
  stage.appendChild(plan.svg);

  const caption = doc.createElement('div');
  caption.className = 'scene__caption';
  const captionRoom = doc.createElement('strong');
  captionRoom.className = 'scene__caption-room';
  const captionLines = doc.createElement('ul');
  captionLines.className = 'scene__caption-lines';
  caption.append(captionRoom, captionLines);
  captionRoom.textContent = t('scene.caption.idle');

  const live = doc.createElement('p');
  live.className = 'scene__live';
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');

  section.append(stage, caption, live);
  root.appendChild(section);

  const camera = createCamera(plan.svg, stage, { narrow: narrowMql.matches, reduced: isReduced });
  const secretary = createSecretary(doc, plan.actors, {
    start: SPOTS.reception,
    reduced: isReduced,
    onMove: (p) => camera.track(p),
    bubbleText: t('scene.question'),
  });
  camera.refresh();

  const tweens = new Set<gsap.core.Animation>();
  const keep = <T extends gsap.core.Animation>(a: T): T => (tweens.add(a), a);

  let state = initialState();
  let destroyed = false;

  const onReduced = (e: MediaQueryListEvent) => {
    reduced = e.matches;
    section.classList.toggle('is-reduced', reduced);
  };
  const onNarrow = (e: MediaQueryListEvent) => {
    section.classList.toggle('is-narrow', e.matches);
    camera.setNarrow(e.matches);
  };
  const onResize = () => camera.refresh();
  reducedMql.addEventListener('change', onReduced);
  narrowMql.addEventListener('change', onNarrow);
  window.addEventListener('resize', onResize);

  function renderCaption(s: SceneState): void {
    if (!s.active) return;
    captionRoom.textContent = roomName(s.active);
    const lines = s.waitingAnswers ? [t('scene.question')] : s.rooms[s.active].lines.slice(-CAPTION_LINES);
    captionLines.replaceChildren(
      ...lines.map((line) => {
        const li = doc.createElement('li');
        li.textContent = line;
        return li;
      }),
    );
  }

  function celebrate(): void {
    const label = t(state.hasCv ? 'scene.cvReady' : 'scene.reportReady');
    setPill(plan.badgeBg, plan.badgeText, label, 0, 8.5, 9);
    // Keep the star on the left edge of the pill.
    const w = Number(plan.badgeBg.getAttribute('width'));
    plan.badgeBg.setAttribute('x', String(-w / 2 - 4));
    plan.badgeBg.setAttribute('width', String(w + 8));
    plan.badgeText.setAttribute('x', '4');
    plan.badge.querySelector('[data-part="badge-star"]')?.setAttribute('transform', `translate(${-w / 2 + 3} -1)`);
    plan.badge.setAttribute('visibility', 'visible');
    const inner = plan.badge.querySelector('[data-part="badge-inner"]')!;
    if (reduced) return;
    const pop = { s: 0 };
    keep(
      gsap.to(pop, {
        s: 1,
        duration: 0.6,
        ease: 'back.out(2.4)',
        onUpdate: () => inner.setAttribute('transform', `translate(${BADGE_AT.x} ${BADGE_AT.y}) scale(${pop.s.toFixed(3)})`),
      }),
    );
    const burst = { k: 0.6, o: 1 };
    keep(
      gsap.to(burst, {
        k: 1.5,
        o: 0,
        duration: 0.9,
        ease: 'power2.out',
        delay: 0.15,
        onUpdate: () => {
          plan.sparkles.setAttribute('transform', `translate(${BADGE_AT.x} ${BADGE_AT.y}) scale(${burst.k.toFixed(3)})`);
          plan.sparkles.setAttribute('opacity', burst.o.toFixed(3));
        },
      }),
    );
  }

  function render(prev: SceneState, next: SceneState): void {
    for (const room of ROOM_ORDER) {
      const a = prev.rooms[room];
      const b = next.rooms[room];
      if (a === b) continue;
      const view = plan.rooms[room];
      if (a.status !== b.status) {
        view.g.classList.remove(`is-${a.status}`);
        view.g.classList.add(`is-${b.status}`);
        renderStatus(view, room, b);
      }
      if (a.lines !== b.lines) renderTicker(view.ticker, b);
    }
    if (
      prev.active !== next.active ||
      prev.waitingAnswers !== next.waitingAnswers ||
      (next.active && prev.rooms[next.active].lines !== next.rooms[next.active].lines)
    ) {
      renderCaption(next);
    }
    if (prev.folder !== next.folder) secretary.setFolder(next.folder);
    secretary.showBubble(next.waitingAnswers);

    const moved = prev.secretaryAt !== next.secretaryAt || prev.waitingAnswers !== next.waitingAnswers;
    if (next.done && !prev.done) {
      captionRoom.textContent = t(next.hasCv ? 'scene.cvReady' : 'scene.reportReady');
      captionLines.replaceChildren();
      camera.focus(SPOTS.reception);
      secretary.moveTo(SPOTS.reception, () => {
        if (destroyed) return;
        secretary.handOver(CANDIDATE, () => {
          if (!destroyed) celebrate();
        });
      });
    } else if (moved) {
      const target = next.waitingAnswers ? WAIT_POINT : SPOTS[next.secretaryAt];
      camera.focus(target);
      secretary.moveTo(target);
    }
  }

  const scene: Scene = {
    get state() {
      return state;
    },
    handle(e) {
      if (destroyed) return;
      const prev = state;
      state = reduce(prev, e);
      render(prev, state);
      const msg = announcement(e);
      if (msg) live.textContent = msg;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      reducedMql.removeEventListener('change', onReduced);
      narrowMql.removeEventListener('change', onNarrow);
      window.removeEventListener('resize', onResize);
      for (const a of tweens) a.kill();
      tweens.clear();
      secretary.destroy();
      camera.destroy();
      section.remove();
      if (mounted.get(root) === scene) mounted.delete(root);
    },
  };
  mounted.set(root, scene);
  return scene;
}

/** Mounts the scene in `root`; `onReady` receives it once it is in the DOM. */
export function mountScene(
  root: HTMLElement,
  onReady?: (scene: Scene) => void,
  opts?: SceneOptions,
): Scene {
  const scene = createScene(root, opts);
  onReady?.(scene);
  return scene;
}
