// Decorative CSS-3D hiring floor for the home hero: tilted plane, extruded walls,
// pawns that stand up to face the viewer, and a secretary walking the corridor.
// Pure CSS (no library, no script after mount); styles live in styles.css.
import { t } from '../i18n';
import { h } from './dom';

interface Room {
  key: string;
  x: number;
  y: number;
  floor: string;
  pawn?: string;
  /** Seconds into the 16 s loop at which the room lights up. */
  delay: number;
}

const ROOMS: Room[] = [
  { key: 'ats', x: 0, y: 0, floor: '#3a6ea5', pawn: '#8fa3bf', delay: 0 },
  { key: 'recruiter', x: 230, y: 0, floor: '#c9962b', pawn: '#e8e2d0', delay: 2 },
  { key: 'managerCeo', x: 460, y: 0, floor: '#b5533c', pawn: '#3b5b8c', delay: 4 },
  { key: 'colleagueRival', x: 690, y: 0, floor: '#4c9a6a', pawn: '#c8603a', delay: 6 },
  { key: 'reception', x: 0, y: 280, floor: '#a89478', pawn: '#4f7fbf', delay: 14 },
  { key: 'reportScore', x: 230, y: 280, floor: '#7b5ea7', pawn: '#e8e2d0', delay: 8 },
  { key: 'writer', x: 460, y: 280, floor: '#c9558a', pawn: '#d77a9a', delay: 10 },
  { key: 'archive', x: 690, y: 280, floor: '#5a6275', delay: 15 },
];

function pawn(color: string, cls = ''): HTMLElement {
  return h(
    'div',
    { class: `h3-pawn ${cls}`.trim() },
    h('div', { class: 'h3-pawn__bill' }, h('i', { class: 'h3-pawn__head' }), h('i', { class: 'h3-pawn__body', style: `background:${color}` })),
  );
}

function room(r: Room): HTMLElement {
  const el = h('div', { class: 'h3-room', style: `left:${r.x}px;top:${r.y}px` });
  el.append(
    h('div', { class: 'h3-floor', style: `background:${r.floor};animation-delay:${r.delay}s` }),
    h('div', { class: 'h3-wall h3-wall--back', style: `background:${r.floor}` }),
    h('div', { class: 'h3-wall h3-wall--left', style: `background:${r.floor}` }),
    h('div', { class: 'h3-desk' }, h('i', { class: 'h3-desk__top' }), h('i', { class: 'h3-desk__front' }), h('i', { class: 'h3-desk__side' })),
  );
  if (r.pawn) el.append(pawn(r.pawn));
  el.append(h('div', { class: 'h3-label' }, h('span', { class: 'h3-label__pill' }, t(`scene.room.${r.key}`))));
  return el;
}

export function renderHero3d(): HTMLElement {
  const world = h(
    'div',
    { class: 'h3-world' },
    h('div', { class: 'h3-slab' }),
    h('div', { class: 'h3-corridor' }),
    ...ROOMS.map(room),
    h('div', { class: 'h3-walker' }, h('div', { class: 'h3-shadow' }), pawn('#ffb347', 'h3-pawn--sec')),
  );
  return h('div', { class: 'hero3d', 'aria-hidden': 'true' }, h('div', { class: 'hero3d__stage' }, world));
}
