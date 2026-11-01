// The floor plan: geometry (pure constants) and the SVG builder.
// One-floor recruitment office seen from above, "dollhouse without a roof".
// Static decor is trusted markup; every visible label is set with textContent.
import type { SceneRoomId, SpotId } from './rooms';
import {
  chartBoard,
  collar,
  desk,
  glasses,
  lamp,
  laptop,
  monitor,
  mug,
  papers,
  person,
  plant,
  robot,
  rug,
  searchGlass,
  shelf,
  sofa,
  stopwatch,
  tie,
  trophy,
  waterCooler,
} from './figures';

export interface Point {
  x: number;
  y: number;
}
export interface Rect extends Point {
  w: number;
  h: number;
}

export const SVG_NS = 'http://www.w3.org/2000/svg';
const XHTML_NS = 'http://www.w3.org/1999/xhtml';

export const VIEW_W = 640;
export const VIEW_H = 448;
const COL_W = 152;
const LEFT = 16;
const TOP = { y0: 16, y1: 196 };
const BOTTOM = { y0: 252, y1: 432 };
export const CORRIDOR = { y0: 196, y1: 252 };
export const CORRIDOR_Y = 224;
const DOOR_HALF = 18;

/** Which set of rooms the plan shows: the CV analysis (default) or the job search. */
export type SceneMode = 'analysis' | 'search';

type Slot = SpotId | 'archive' | 'lounge';
// The search desks reuse the top-row cells of the analysis panel: same walls, doors,
// corridor and camera bounds, so the analysis plan is drawn exactly as before.
const LAYOUT: Record<Slot, { col: number; row: 'top' | 'bottom' }> = {
  search: { col: 0, row: 'top' },
  links: { col: 1, row: 'top' },
  scoring: { col: 2, row: 'top' },
  lounge: { col: 3, row: 'top' },
  ats: { col: 0, row: 'top' },
  recruiter: { col: 1, row: 'top' },
  managerCeo: { col: 2, row: 'top' },
  colleagueRival: { col: 3, row: 'top' },
  reception: { col: 0, row: 'bottom' },
  reportScore: { col: 1, row: 'bottom' },
  writer: { col: 2, row: 'bottom' },
  archive: { col: 3, row: 'bottom' },
};

export function roomRect(slot: Slot): Rect {
  const { col, row } = LAYOUT[slot];
  const band = row === 'top' ? TOP : BOTTOM;
  return { x: LEFT + col * COL_W, y: band.y0, w: COL_W, h: band.y1 - band.y0 };
}

const cxOf = (slot: Slot) => LEFT + LAYOUT[slot].col * COL_W + COL_W / 2;

/** Where the secretary stands in each room (always on the vertical line of its door). */
export const SPOTS: Record<SpotId, Point> = {
  reception: { x: cxOf('reception'), y: 290 },
  ats: { x: cxOf('ats'), y: 172 },
  recruiter: { x: cxOf('recruiter'), y: 172 },
  managerCeo: { x: cxOf('managerCeo'), y: 172 },
  colleagueRival: { x: cxOf('colleagueRival'), y: 172 },
  reportScore: { x: cxOf('reportScore'), y: 274 },
  writer: { x: cxOf('writer'), y: 274 },
  search: { x: cxOf('search'), y: 172 },
  links: { x: cxOf('links'), y: 172 },
  scoring: { x: cxOf('scoring'), y: 172 },
};

/** Rooms drawn in each mode (decor rooms included), in drawing order. */
export const MODE_SLOTS: Record<SceneMode, readonly Slot[]> = {
  analysis: ['reception', 'ats', 'recruiter', 'managerCeo', 'colleagueRival', 'reportScore', 'writer', 'archive'],
  search: ['reception', 'search', 'links', 'scoring', 'lounge', 'reportScore', 'writer', 'archive'],
};

/** At the writer's door, corridor side, while the user answers questions. */
export const WAIT_POINT: Point = { x: cxOf('writer'), y: 236 };
/** Search mode: at the links desk's door, corridor side, while the user pastes (bubble clear of the ticker). */
export const PASTE_POINT: Point = { x: cxOf('links'), y: 236 };
/** The candidate's lap (handover target) and the "CV ready" badge anchor. */
export const CANDIDATE: Point = { x: 44, y: 352 };
export const BADGE_AT: Point = { x: 64, y: 312 };

export const FULL_VIEW: Rect = { x: 0, y: 0, w: VIEW_W, h: VIEW_H };

/** Static art of each room (furniture + specialists). */
function roomArt(slot: Slot): string {
  const r = roomRect(slot);
  const cx = r.x + r.w / 2;
  switch (slot) {
    case 'ats':
      return plant(r.x + 136, 178, 0.85) + robot(cx, 73) + desk(cx - 36, 83, 72) + monitor(cx + 20, 92) + papers(cx - 20, 90, 6);
    case 'recruiter':
      return (
        plant(r.x + 16, 178, 0.85) +
        person(cx, 73, { shirt: 'sc-c-mustard', hair: 'sc-h-brown', skin: 'sc-s-2', extra: collar }) +
        desk(cx - 36, 83, 72) +
        stopwatch(cx + 20, 90) +
        papers(cx - 18, 90, -10) +
        mug(cx - 4, 91)
      );
    case 'managerCeo':
      return (
        plant(r.x + 136, 178, 0.85) +
        person(cx - 20, 73, { shirt: 'sc-c-navy', hair: 'sc-h-dark', skin: 'sc-s-3', style: 'long', extra: collar }) +
        person(cx + 20, 71, { shirt: 'sc-c-charcoal', hair: 'sc-h-grey', skin: 'sc-s-1', extra: tie + glasses }) +
        desk(cx - 44, 83, 88) +
        laptop(cx, 93) +
        papers(cx - 28, 91, 8) +
        mug(cx + 30, 91, 'sc-c-paper')
      );
    case 'colleagueRival':
      return (
        plant(r.x + 16, 178, 0.85) +
        person(cx - 20, 73, { shirt: 'sc-c-sage', hair: 'sc-h-blond', skin: 'sc-s-1', style: 'bun' }) +
        person(cx + 20, 73, { shirt: 'sc-c-terra', hair: 'sc-h-dark', skin: 'sc-s-2' }) +
        desk(cx - 44, 83, 88) +
        mug(cx - 26, 91, 'sc-c-sage') +
        trophy(cx + 28, 91) +
        papers(cx, 91, 4)
      );
    case 'reportScore':
      return (
        rug(r.x + 18, 330, 92, 44, 'sc-c-rug-cool') +
        person(cx - 14, 336, { shirt: 'sc-c-plum', hair: 'sc-h-dark', skin: 'sc-s-3', style: 'bun', extra: glasses }) +
        desk(cx - 46, 346, 64) +
        papers(cx - 30, 354, -6) +
        papers(cx - 22, 353, 9) +
        chartBoard(cx + 32, 352)
      );
    case 'writer':
      return (
        lamp(cx + 30, 354) +
        person(cx, 336, { shirt: 'sc-c-rose', hair: 'sc-h-brown', skin: 'sc-s-1', style: 'long' }) +
        desk(cx - 42, 346, 84) +
        laptop(cx, 356) +
        papers(cx - 28, 354, -12) +
        papers(cx - 24, 352, 4) +
        mug(cx + 26, 353, 'sc-c-rose')
      );
    case 'reception':
      return (
        rug(r.x + 6, 318, 70, 62) +
        sofa(CANDIDATE.x, 352) +
        person(CANDIDATE.x, 342, { shirt: 'sc-c-sky', hair: 'sc-h-dark', skin: 'sc-s-2' }) +
        desk(r.x + 98, 328, 46, 18) +
        monitor(r.x + 121, 337) +
        plant(r.x + 136, 270, 1.1) +
        plant(r.x + 136, 372, 0.9)
      );
    case 'search':
      // The local engine reading the sites: a robot at a screen, a magnifier.
      return (
        plant(r.x + 136, 178, 0.85) +
        robot(cx - 14, 73) +
        desk(cx - 44, 83, 88) +
        monitor(cx - 14, 92) +
        searchGlass(cx + 24, 91) +
        papers(cx + 6, 92, 6)
      );
    case 'links':
      // You open the link, copy, paste: a laptop and a stack waiting for the paste.
      return (
        plant(r.x + 16, 178, 0.85) +
        person(cx, 73, { shirt: 'sc-c-sky', hair: 'sc-h-blond', skin: 'sc-s-1', style: 'long' }) +
        desk(cx - 36, 83, 72) +
        laptop(cx, 93) +
        papers(cx - 24, 91, -10) +
        mug(cx + 24, 91, 'sc-c-sky')
      );
    case 'scoring':
      return (
        plant(r.x + 136, 178, 0.85) +
        person(cx - 12, 73, { shirt: 'sc-c-sage', hair: 'sc-h-grey', skin: 'sc-s-3', extra: glasses }) +
        desk(cx - 44, 83, 88) +
        papers(cx - 28, 91, 8) +
        stopwatch(cx + 4, 90) +
        chartBoard(cx + 30, 90)
      );
    case 'lounge':
      return (
        rug(r.x + 30, 62, 92, 56) +
        sofa(cx - 22, 92) +
        sofa(cx + 22, 92) +
        mug(cx, 88, 'sc-c-mustard') +
        plant(r.x + 16, 178, 0.9) +
        plant(r.x + 136, 178, 0.85)
      );
    case 'archive':
      return (
        shelf(r.x + 8, 258, 136) +
        shelf(r.x + 8, 296, 100) +
        shelf(r.x + 8, 334, 120) +
        `<rect class="sc-c-steel-l sc-st-line" x="${r.x + 118}" y="296" width="26" height="30" rx="2" stroke-width="0.6"/>` +
        `<path class="sc-st-line" d="M${r.x + 122} 306 h18 M${r.x + 122} 316 h18" stroke-width="0.8"/>` +
        plant(r.x + 132, 372, 0.9)
      );
    default:
      return '';
  }
}

function wallsPath(): string {
  const d: string[] = [];
  // Corridor-side walls with door gaps (archive door stays closed).
  const topDoors = (['ats', 'recruiter', 'managerCeo', 'colleagueRival'] as Slot[]).map(cxOf);
  const botDoors = (['reception', 'reportScore', 'writer'] as Slot[]).map(cxOf);
  const run = (y: number, doors: number[]) => {
    let x = LEFT;
    for (const c of doors) {
      d.push(`M${x} ${y} H${c - DOOR_HALF}`);
      x = c + DOOR_HALF;
    }
    d.push(`M${x} ${y} H${LEFT + 4 * COL_W}`);
  };
  run(TOP.y1, topDoors);
  run(BOTTOM.y0, botDoors);
  for (let i = 1; i < 4; i++) {
    const x = LEFT + i * COL_W;
    d.push(`M${x} ${TOP.y0} V${TOP.y1}`, `M${x} ${BOTTOM.y0} V${BOTTOM.y1}`);
  }
  return d.join(' ');
}

function doorSwings(): string {
  const arcs: string[] = [];
  for (const s of ['ats', 'recruiter', 'managerCeo', 'colleagueRival'] as Slot[]) {
    const c = cxOf(s) - DOOR_HALF;
    arcs.push(`M${c} ${TOP.y1} L${c} ${TOP.y1 - 2 * DOOR_HALF} A${2 * DOOR_HALF} ${2 * DOOR_HALF} 0 0 1 ${c + 2 * DOOR_HALF} ${TOP.y1}`);
  }
  for (const s of ['reception', 'reportScore', 'writer'] as Slot[]) {
    const c = cxOf(s) + DOOR_HALF;
    arcs.push(`M${c} ${BOTTOM.y0} L${c} ${BOTTOM.y0 + 2 * DOOR_HALF} A${2 * DOOR_HALF} ${2 * DOOR_HALF} 0 0 1 ${c - 2 * DOOR_HALF} ${BOTTOM.y0}`);
  }
  return arcs.join(' ');
}

function defs(uid: string): string {
  return `<defs>
  <pattern id="${uid}-planks" width="40" height="14" patternUnits="userSpaceOnUse">
    <rect class="sc-corridor" width="40" height="14"/>
    <path class="sc-st-plank" d="M0 13.5 H40 M12 0 V7 M32 7 V14 M0 7 H40" stroke-width="0.7"/>
  </pattern>
  <pattern id="${uid}-tiles" width="12" height="12" patternUnits="userSpaceOnUse">
    <path class="sc-st-tile" d="M12 0 V12 H0" fill="none" stroke-width="0.5"/>
  </pattern>
  <radialGradient id="${uid}-pool"><stop offset="0" class="sc-pool-in"/><stop offset="1" class="sc-pool-out"/></radialGradient>
</defs>`;
}

function corridorDecor(uid: string): string {
  const pools = [92, 244, 396, 548]
    .map((x) => `<ellipse cx="${x}" cy="${CORRIDOR_Y}" rx="54" ry="26" fill="url(#${uid}-pool)"/>`)
    .join('');
  return `<rect x="${LEFT}" y="${CORRIDOR.y0}" width="${4 * COL_W}" height="${CORRIDOR.y1 - CORRIDOR.y0}" fill="url(#${uid}-planks)"/>
  ${pools}
  <rect class="sc-c-runner" x="${LEFT + 34}" y="${CORRIDOR_Y - 9}" width="${4 * COL_W - 68}" height="18" rx="3"/>
  <path class="sc-st-runner" d="M${LEFT + 38} ${CORRIDOR_Y - 5.5} H${LEFT + 4 * COL_W - 38} M${LEFT + 38} ${CORRIDOR_Y + 5.5} H${LEFT + 4 * COL_W - 38}" stroke-width="0.8" stroke-dasharray="3 3"/>
  ${waterCooler(LEFT + 4 * COL_W - 14, CORRIDOR.y0 + 14)}
  ${plant(LEFT + 12, CORRIDOR.y1 - 12, 0.9)}`;
}

export interface RoomView {
  g: SVGGElement;
  ticker: HTMLElement;
  status: SVGGElement;
  statusBg: SVGRectElement;
  statusText: SVGTextElement;
}

export interface FloorPlan {
  svg: SVGSVGElement;
  /** Live rooms (ticker + status) present in this plan's mode. */
  rooms: Partial<Record<SceneRoomId, RoomView>>;
  /** Layer above the rooms, for the secretary. */
  actors: SVGGElement;
  badge: SVGGElement;
  badgeText: SVGTextElement;
  badgeBg: SVGRectElement;
  sparkles: SVGGElement;
}

function el<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = doc.createElementNS(SVG_NS, tag) as SVGElementTagNameMap[K];
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

/** Trusted static markup only (see figures.ts); never pass event text here. */
function staticGroup(doc: Document, markup: string, attrs: Record<string, string | number> = {}): SVGGElement {
  const g = el(doc, 'g', attrs);
  g.innerHTML = markup;
  return g;
}

function label(doc: Document, x: number, y: number, cls: string, text: string): SVGTextElement {
  const node = el(doc, 'text', { x, y, class: cls, 'text-anchor': 'middle' });
  node.textContent = text;
  return node;
}

/** Rough text width in user units (no layout engine needed, works in jsdom). */
export function textWidth(text: string, fontSize: number): number {
  return text.length * fontSize * 0.56;
}

export function setPill(bg: SVGRectElement, text: SVGTextElement, value: string, cx: number, fontSize: number, pad = 7): void {
  text.textContent = value;
  const w = textWidth(value, fontSize) + pad * 2;
  bg.setAttribute('x', String(cx - w / 2));
  bg.setAttribute('width', String(w));
}

export function buildFloorPlan(
  doc: Document,
  uid: string,
  tr: (key: string) => string,
  mode: SceneMode = 'analysis',
): FloorPlan {
  const svg = el(doc, 'svg', {
    viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
    preserveAspectRatio: 'xMidYMid meet',
    'aria-hidden': 'true',
    focusable: 'false',
    class: 'scene__svg',
  });
  svg.appendChild(staticGroup(doc, defs(uid)));

  // Building shell + soft drop shadow.
  svg.appendChild(
    staticGroup(
      doc,
      `<rect class="sc-shadow-soft" x="14" y="16" width="${VIEW_W - 20}" height="${VIEW_H - 20}" rx="12"/>
       <rect class="sc-floor" x="8" y="8" width="${VIEW_W - 16}" height="${VIEW_H - 16}" rx="10"/>
       ${corridorDecor(uid)}`,
    ),
  );

  const rooms: Partial<Record<SceneRoomId, RoomView>> = {};
  // In search mode the report and writer rooms are plain decor (no ticker, no subtitle).
  const searchDecor = (slot: Slot) => mode === 'search' && (slot === 'reportScore' || slot === 'writer');
  const decor = (slot: Slot) => slot === 'reception' || slot === 'archive' || slot === 'lounge' || searchDecor(slot);
  for (const slot of MODE_SLOTS[mode]) {
    const r = roomRect(slot);
    const cx = r.x + r.w / 2;
    const top = LAYOUT[slot].row === 'top';
    const g = el(doc, 'g', { class: `room is-idle sc-room-${slot}`, 'data-room': slot });
    g.appendChild(
      staticGroup(
        doc,
        `<rect class="sc-rt" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>
         <rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="url(#${uid}-tiles)"/>
         <rect class="room__glow" x="${r.x + 4}" y="${r.y + 4}" width="${r.w - 8}" height="${r.h - 8}" rx="6" stroke-width="2.5"/>`,
      ),
    );
    g.appendChild(staticGroup(doc, roomArt(slot), { class: 'room__art' }));

    const nameY = top ? r.y + 20 : r.y + r.h - 26;
    g.appendChild(label(doc, cx, nameY, 'sc-name', tr(`scene.room.${slot}`)));
    if (slot !== 'archive' && !searchDecor(slot)) g.appendChild(label(doc, cx, nameY + 12, 'sc-sub', tr(`scene.sub.${slot}`)));

    if (!decor(slot)) {
      const room = slot as SceneRoomId;
      // Done check, top-right corner.
      g.appendChild(
        staticGroup(
          doc,
          `<circle class="sc-c-ok" cx="${r.x + r.w - 15}" cy="${r.y + 15}" r="7"/><path class="sc-st-paper" d="M${r.x + r.w - 18.4} ${r.y + 15.2} l2.4 2.4 l4.4 -4.8" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
          { class: 'room__check' },
        ),
      );
      // Live ticker (HTML inside the SVG so long lines wrap/ellipsize).
      const tickerY = top ? 104 : r.y + 30;
      const fo = el(doc, 'foreignObject', { x: r.x + 8, y: tickerY, width: r.w - 16, height: top ? 40 : 38, class: 'room__ticker' });
      const ticker = doc.createElementNS(XHTML_NS, 'div') as HTMLElement;
      ticker.setAttribute('class', 'scene-ticker');
      fo.appendChild(ticker);
      g.appendChild(fo);
      // Status pill (needs_key / error).
      const pillY = top ? 124 : r.y + 50;
      const status = el(doc, 'g', { class: 'room__status', 'data-part': 'status' });
      const statusBg = el(doc, 'rect', { x: cx - 30, y: pillY - 9, width: 60, height: 15, rx: 7.5, class: 'room__status-bg' });
      const statusText = el(doc, 'text', { x: cx, y: pillY + 1.6, 'text-anchor': 'middle', class: 'room__status-text' });
      status.append(statusBg, statusText);
      g.appendChild(status);
      rooms[room] = { g, ticker, status, statusBg, statusText };
    }
    svg.appendChild(g);
  }

  // Walls on top of the floors.
  svg.appendChild(
    staticGroup(
      doc,
      `<path class="sc-st-swing" d="${doorSwings()}" fill="none" stroke-width="0.8" stroke-dasharray="2 2"/>
       <path class="sc-st-wall" d="${wallsPath()}" fill="none" stroke-width="4" stroke-linecap="square"/>
       <rect class="sc-st-wall" x="${LEFT}" y="${TOP.y0}" width="${4 * COL_W}" height="${BOTTOM.y1 - TOP.y0}" fill="none" stroke-width="5" rx="3"/>
       <rect class="sc-c-door" x="${cxOf('archive') - DOOR_HALF}" y="${BOTTOM.y0 - 2}" width="${2 * DOOR_HALF}" height="4" rx="1"/>`,
    ),
  );

  const actors = el(doc, 'g', { class: 'scene__actors' });
  svg.appendChild(actors);

  const badge = el(doc, 'g', { 'data-part': 'badge', visibility: 'hidden', class: 'scene__badge' });
  const badgeInner = el(doc, 'g', { 'data-part': 'badge-inner', transform: `translate(${BADGE_AT.x} ${BADGE_AT.y})` });
  const badgeBg = el(doc, 'rect', { x: -30, y: -10, width: 60, height: 18, rx: 9, class: 'scene__badge-bg' });
  const badgeText = el(doc, 'text', { x: 4, y: 3, 'text-anchor': 'middle', class: 'scene__badge-text' });
  badgeInner.append(
    badgeBg,
    staticGroup(doc, `<path class="sc-c-mustard" d="M0 -4.2 L1.2 -1.3 L4.2 -1.2 L1.9 0.8 L2.6 3.8 L0 2.2 L-2.6 3.8 L-1.9 0.8 L-4.2 -1.2 L-1.2 -1.3 Z"/>`, {
      'data-part': 'badge-star',
    }),
    badgeText,
  );
  badge.appendChild(badgeInner);
  const sparkles = el(doc, 'g', { class: 'scene__sparkles', transform: `translate(${BADGE_AT.x} ${BADGE_AT.y})`, opacity: 0 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    sparkles.appendChild(
      el(doc, 'line', {
        x1: Math.cos(a) * 20,
        y1: Math.sin(a) * 14,
        x2: Math.cos(a) * 27,
        y2: Math.sin(a) * 19,
        class: i % 2 ? 'sc-st-accent' : 'sc-st-mustard',
        'stroke-width': 1.6,
        'stroke-linecap': 'round',
      }),
    );
  }
  svg.append(sparkles, badge);

  return { svg, rooms, actors, badge, badgeText, badgeBg, sparkles };
}
