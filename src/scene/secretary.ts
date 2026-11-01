// The secretary: a figurine carrying the CV folder from room to room via the corridor.
// GSAP tweens a plain {x, y} object and we write the transform attribute ourselves
// (no getBBox / CSS transforms needed, so it also runs under jsdom).
import { gsap } from 'gsap';
import { CORRIDOR, CORRIDOR_Y, SVG_NS, setPill, type Point } from './floorplan';
import { person } from './figures';

const SPEED = 170; // plan units per second
const MAX_SHEETS = 7;

/** Axis-aligned route: down/up its door line to the corridor, along it, then into the room. */
export function routeBetween(from: Point, to: Point): Point[] {
  if (from.x === to.x && from.y === to.y) return [];
  if (Math.abs(from.x - to.x) < 0.5) return [to];
  const inCorridor = from.y >= CORRIDOR.y0 && from.y <= CORRIDOR.y1;
  const y = inCorridor ? from.y : CORRIDOR_Y;
  const pts: Point[] = [];
  if (from.y !== y) pts.push({ x: from.x, y });
  pts.push({ x: to.x, y });
  if (to.y !== y) pts.push(to);
  return pts;
}

/** Transform suffix for a segment: mirrored when walking left, null when x does not change. */
export function facingFor(from: Point, to: Point): '' | ' scale(-1 1)' | null {
  if (Math.abs(to.x - from.x) < 0.5) return null;
  return to.x < from.x ? ' scale(-1 1)' : '';
}

export interface Secretary {
  readonly el: SVGGElement;
  position(): Point;
  moveTo(target: Point, onArrive?: () => void): void;
  setFolder(count: number): void;
  showBubble(visible: boolean): void;
  /** Slide the folder from her hand to `lap` (absolute plan coords). */
  handOver(lap: Point, onDone?: () => void): void;
  destroy(): void;
}

export interface SecretaryOpts {
  start: Point;
  reduced: () => boolean;
  onMove: (p: Point) => void;
  bubbleText: string;
}

const FOLDER_REST: Point = { x: 9, y: 3 };

export function createSecretary(doc: Document, parent: SVGGElement, o: SecretaryOpts): Secretary {
  const pos: Point = { ...o.start };
  const folderPos: Point = { ...FOLDER_REST };
  const bob = { y: 0 };
  const tweens = new Set<gsap.core.Animation>();
  const track = <T extends gsap.core.Animation>(t: T): T => {
    tweens.add(t);
    t.eventCallback('onInterrupt', () => tweens.delete(t));
    return t;
  };
  let walk: gsap.core.Animation | null = null;
  let walkTimeline: gsap.core.Timeline | null = null;
  let bobTween: gsap.core.Tween | null = null;

  const root = doc.createElementNS(SVG_NS, 'g');
  root.setAttribute('data-part', 'secretary');
  root.setAttribute('class', 'scene__secretary');
  const body = doc.createElementNS(SVG_NS, 'g');
  body.setAttribute('class', 'scene__secretary-body');
  // Trusted static markup (figure only).
  body.innerHTML = person(0, -8, { shirt: 'sc-c-teal', hair: 'sc-h-dark', skin: 'sc-s-2', style: 'bun' });
  const folder = doc.createElementNS(SVG_NS, 'g');
  folder.setAttribute('data-part', 'folder');
  const sheets = doc.createElementNS(SVG_NS, 'g');
  const front = doc.createElementNS(SVG_NS, 'g');
  front.innerHTML = `<path class="sc-c-folder-d" d="M-5.5 -7 L-1.5 -7 L-0.5 -8.4 L5.5 -8.4 L5.5 7 L-5.5 7 Z"/><rect class="sc-c-folder" x="-6" y="-5.5" width="12" height="13" rx="1.2"/>`;
  folder.append(sheets, front);
  body.appendChild(folder);

  const bubble = doc.createElementNS(SVG_NS, 'g');
  bubble.setAttribute('data-part', 'bubble');
  bubble.setAttribute('visibility', 'hidden');
  bubble.setAttribute('class', 'scene__bubble');
  const bubbleBg = doc.createElementNS(SVG_NS, 'rect') as SVGRectElement;
  bubbleBg.setAttribute('y', '-50');
  bubbleBg.setAttribute('height', '17');
  bubbleBg.setAttribute('rx', '8.5');
  bubbleBg.setAttribute('class', 'scene__bubble-bg');
  const tail = doc.createElementNS(SVG_NS, 'path');
  tail.setAttribute('d', 'M-4 -33.6 L0 -28 L4 -33.6 Z');
  tail.setAttribute('class', 'scene__bubble-bg');
  const bubbleText = doc.createElementNS(SVG_NS, 'text') as SVGTextElement;
  bubbleText.setAttribute('x', '0');
  bubbleText.setAttribute('y', '-38.6');
  bubbleText.setAttribute('text-anchor', 'middle');
  bubbleText.setAttribute('class', 'scene__bubble-text');
  setPill(bubbleBg, bubbleText, `? ${o.bubbleText}`, 0, 8, 8);
  bubble.append(bubbleBg, tail, bubbleText);

  root.append(body, bubble);
  parent.appendChild(root);

  const render = () => {
    root.setAttribute('transform', `translate(${round(pos.x)} ${round(pos.y)})`);
    o.onMove({ ...pos });
  };
  const renderBob = () => body.setAttribute('transform', `translate(0 ${round(bob.y)})${facing}`);
  const renderFolder = () => folder.setAttribute('transform', `translate(${round(folderPos.x)} ${round(folderPos.y)})`);
  let facing = '';

  const stopWalking = () => {
    walk?.kill();
    walkTimeline?.kill();
    bobTween?.kill();
    walk = walkTimeline = bobTween = null;
    bob.y = 0;
    facing = '';
    renderBob();
  };

  render();
  renderFolder();
  renderBob();

  const api: Secretary = {
    el: root,
    position: () => ({ ...pos }),
    moveTo(target, onArrive) {
      stopWalking();
      const route = routeBetween(pos, target);
      if (o.reduced() || route.length === 0) {
        Object.assign(pos, target);
        render();
        onArrive?.();
        return;
      }
      const tl = track(gsap.timeline({ paused: true }));
      let prev = { ...pos };
      let total = 0;
      for (const p of route) {
        const d = Math.hypot(p.x - prev.x, p.y - prev.y);
        const face = facingFor(prev, p);
        if (face !== null) {
          tl.add(() => {
            facing = face;
            renderBob();
          }, total / SPEED);
        }
        tl.to(pos, { x: p.x, y: p.y, duration: d / SPEED, ease: 'none', onUpdate: render }, total / SPEED);
        total += d;
        prev = p;
      }
      walkTimeline = tl;
      bobTween = track(gsap.to(bob, { y: -1.6, duration: 0.17, ease: 'sine.inOut', repeat: -1, yoyo: true, onUpdate: renderBob }));
      walk = track(
        gsap.to(tl, {
          progress: 1,
          duration: Math.max(0.5, total / SPEED),
          ease: 'power1.inOut',
          onComplete: () => {
            stopWalking();
            onArrive?.();
          },
        }),
      );
    },
    setFolder(count) {
      const n = Math.min(MAX_SHEETS, Math.max(0, count));
      sheets.replaceChildren();
      for (let i = 0; i < n; i++) {
        const s = doc.createElementNS(SVG_NS, 'rect');
        s.setAttribute('x', String(-5 + (i % 2) * 0.6));
        s.setAttribute('y', String(-7.5 - i * 1.1));
        s.setAttribute('width', '10.5');
        s.setAttribute('height', '12');
        s.setAttribute('rx', '0.6');
        s.setAttribute('class', 'sc-c-paper sc-st-line');
        s.setAttribute('stroke-width', '0.4');
        sheets.appendChild(s);
      }
      if (!o.reduced() && n > 0) {
        const pop = { s: 1.25 };
        track(
          gsap.to(pop, {
            s: 1,
            duration: 0.45,
            ease: 'back.out(3)',
            onUpdate: () => front.setAttribute('transform', `scale(${round(pop.s)})`),
          }),
        );
      }
    },
    showBubble(visible) {
      bubble.setAttribute('visibility', visible ? 'visible' : 'hidden');
    },
    handOver(lap, onDone) {
      const to = { x: lap.x - pos.x, y: lap.y - pos.y + 8 };
      if (o.reduced()) {
        Object.assign(folderPos, to);
        renderFolder();
        onDone?.();
        return;
      }
      track(gsap.to(folderPos, { ...to, duration: 0.8, ease: 'power2.inOut', onUpdate: renderFolder, onComplete: onDone }));
    },
    destroy() {
      stopWalking();
      for (const t of tweens) t.kill();
      tweens.clear();
      root.remove();
    },
  };
  return api;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
