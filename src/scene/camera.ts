// Camera: >= 900 px the whole plan is shown; below, the SVG viewBox pans/zooms to
// follow the secretary (who always stands in the active room). Never page scroll.
import { gsap } from 'gsap';
import { FULL_VIEW, type Point, type Rect } from './floorplan';

export { FULL_VIEW };

export const WIDE_MIN_PX = 900;
/** Screen pixels per plan unit on narrow screens (labels stay readable at 375 px). */
const NARROW_SCALE = 1.2;
const MIN_VIEW_W = 280;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * viewBox for a container of cw x ch CSS pixels centred on `focus`.
 * `narrow` defaults to cw < 900; the scene passes the viewport media query instead.
 */
export function computeViewBox(
  cw: number,
  ch: number,
  focus: Point,
  narrow: boolean = cw < WIDE_MIN_PX,
  full: Rect = FULL_VIEW,
): Rect {
  if (!narrow || cw <= 0 || ch <= 0) return { ...full };
  let w = Math.min(full.w, Math.max(MIN_VIEW_W, cw / NARROW_SCALE));
  let h = (w * ch) / cw;
  if (h > full.h) {
    h = full.h;
    w = Math.min(full.w, (h * cw) / ch);
  }
  const x = clamp(focus.x - w / 2, full.x, full.x + full.w - w);
  const y = clamp(focus.y - h / 2, full.y, full.y + full.h - h);
  return { x, y, w, h };
}

export interface Camera {
  /** Ease towards a new focus (room change). */
  focus(p: Point): void;
  /** Follow a moving point frame by frame (secretary walking). */
  track(p: Point): void;
  setNarrow(narrow: boolean): void;
  refresh(): void;
  destroy(): void;
}

export function createCamera(
  svg: SVGSVGElement,
  stage: HTMLElement,
  opts: { narrow: boolean; reduced: () => boolean },
): Camera {
  let narrow = opts.narrow;
  let at: Point = { x: FULL_VIEW.w / 2, y: FULL_VIEW.h / 2 };
  const view: Rect = { ...FULL_VIEW };
  let tween: gsap.core.Tween | null = null;

  // Stage size is cached (track() runs every frame); re-measured on resize/mode change.
  let size = { w: 0, h: 0 };
  const measure = () => {
    const box = stage.getBoundingClientRect();
    size = { w: box.width, h: box.height };
  };
  measure();
  const apply = () => svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
  const target = () => computeViewBox(size.w, size.h, at, narrow);
  const snap = () => {
    tween?.kill();
    tween = null;
    Object.assign(view, target());
    apply();
  };

  const refresh = () => {
    measure();
    snap();
  };
  const observer =
    typeof ResizeObserver === 'function' ? new ResizeObserver(() => refresh()) : null;
  observer?.observe(stage);

  return {
    focus(p) {
      at = p;
      if (!narrow || opts.reduced()) return snap();
      tween?.kill();
      tween = gsap.to(view, { ...target(), duration: 0.7, ease: 'power2.inOut', onUpdate: apply });
    },
    track(p) {
      at = p;
      if (narrow) snap();
    },
    setNarrow(n) {
      narrow = n;
      measure();
      snap();
    },
    refresh,
    destroy() {
      observer?.disconnect();
      tween?.kill();
      tween = null;
    },
  };
}
