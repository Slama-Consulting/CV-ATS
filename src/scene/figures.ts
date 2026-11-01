// Illustration vocabulary of the scene: flat vector figurines and furniture.
// Every function returns STATIC, trusted SVG markup (numbers and class names only).
// No event or user text ever goes through these strings.

export interface PersonOpts {
  shirt: string;
  hair: string;
  skin: string;
  /** 'short' | 'bun' | 'long' | 'bald' */
  style?: 'short' | 'bun' | 'long' | 'bald';
  extra?: string;
}

const HAIR: Record<NonNullable<PersonOpts['style']>, (c: string) => string> = {
  short: (c) =>
    `<path class="${c}" d="M-6.5 -6 C-6.9 -11.6 -3.6 -13.2 0 -13.2 C3.6 -13.2 6.9 -11.6 6.5 -6 C4.6 -9.2 -1.2 -9.8 -6.5 -6 Z"/>`,
  bun: (c) =>
    `<circle class="${c}" cx="0" cy="-13.6" r="3.4"/><path class="${c}" d="M-6.5 -5.5 C-6.9 -11.6 -3.6 -12.8 0 -12.8 C3.6 -12.8 6.9 -11.6 6.5 -5.5 C5 -8.6 -5 -8.6 -6.5 -5.5 Z"/>`,
  long: (c) =>
    `<path class="${c}" d="M-7 2 C-8.6 -4 -7.6 -13.4 0 -13.4 C7.6 -13.4 8.6 -4 7 2 L5.4 2 C5.8 -3 5.4 -7.6 3.4 -9 C0.6 -7 -3 -6.6 -5.6 -6.8 C-5.8 -3 -5.6 0 -5.4 2 Z"/>`,
  bald: (c) => `<path class="${c}" d="M-6.4 -4.6 C-6.8 -6.4 -6.6 -7.2 -6 -8 L-5 -5 Z M6.4 -4.6 C6.8 -6.4 6.6 -7.2 6 -8 L5 -5 Z"/>`,
};

/** A seated/standing figurine; (x, y) is the shoulder line, shadow at y + 13. */
export function person(x: number, y: number, o: PersonOpts): string {
  const style = o.style ?? 'short';
  return `<g transform="translate(${x} ${y})">
  <ellipse class="sc-shadow" cx="0" cy="13.5" rx="12" ry="3.2"/>
  <path class="${o.shirt}" d="M-10.5 13 C-10.5 3.2 -7.2 0 0 0 C7.2 0 10.5 3.2 10.5 13 Z"/>
  <path class="sc-skin-shade" d="M-2.6 0 L0 3.4 L2.6 0 Z"/>
  <circle class="${o.skin}" cx="0" cy="-6" r="6.2"/>
  ${HAIR[style](o.hair)}
  ${o.extra ?? ''}
</g>`;
}

export const tie = `<path class="sc-c-tie" d="M0 1.2 L-1.7 3.4 L0 10.5 L1.7 3.4 Z"/>`;
export const collar = `<path class="sc-c-paper" d="M-3.6 0.2 L0 3.6 L3.6 0.2 L1.8 0 L0 1.6 L-1.8 0 Z"/>`;
export const glasses = `<g class="sc-st-ink" fill="none" stroke-width="0.8"><circle cx="-2.4" cy="-6" r="1.8"/><circle cx="2.4" cy="-6" r="1.8"/><path d="M-0.6 -6 L0.6 -6"/></g>`;

/** The ATS robot. */
export function robot(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})">
  <ellipse class="sc-shadow" cx="0" cy="13.5" rx="12" ry="3.2"/>
  <rect class="sc-c-steel" x="-10" y="0" width="20" height="13" rx="4"/>
  <circle class="sc-c-glow" cx="0" cy="6.5" r="2"/>
  <path class="sc-st-steel" d="M0 -15 L0 -18" stroke-width="1.4" stroke-linecap="round"/>
  <circle class="sc-c-accent" cx="0" cy="-19" r="1.7"/>
  <rect class="sc-c-steel-l" x="-8.5" y="-15" width="17" height="13.5" rx="4"/>
  <rect class="sc-c-screen" x="-6.5" y="-12.6" width="13" height="8.6" rx="2.2"/>
  <circle class="sc-c-glow" cx="-2.6" cy="-8.4" r="1.3"/>
  <circle class="sc-c-glow" cx="2.6" cy="-8.4" r="1.3"/>
</g>`;
}

/** A desk seen from slightly above; (x, y) is its top-left corner. */
export function desk(x: number, y: number, w: number, h = 15): string {
  return `<g>
  <rect class="sc-shadow" x="${x + 1.5}" y="${y + 3}" width="${w}" height="${h}" rx="3"/>
  <rect class="sc-wood" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>
  <rect class="sc-wood-d" x="${x}" y="${y + h - 3.5}" width="${w}" height="3.5" rx="1.5"/>
</g>`;
}

export function monitor(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><rect class="sc-c-screen" x="-8" y="-9" width="16" height="10" rx="1.6"/><rect class="sc-c-glow-soft" x="-6.4" y="-7.6" width="12.8" height="7.2" rx="1"/><rect class="sc-wood-d" x="-2" y="1" width="4" height="2"/></g>`;
}

export function laptop(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><path class="sc-c-steel" d="M-8 0 L8 0 L9.5 3 L-9.5 3 Z"/><rect class="sc-c-screen" x="-7" y="-8" width="14" height="8" rx="1.2"/><path class="sc-c-glow-soft" d="M-5 -6 L3 -6 M-5 -4 L5 -4 M-5 -2 L1 -2" stroke-width="0.9" fill="none" stroke="currentColor"/></g>`;
}

export function papers(x: number, y: number, rot = -8): string {
  return `<g transform="translate(${x} ${y}) rotate(${rot})"><rect class="sc-c-paper sc-st-line" x="-4" y="-5" width="8" height="10" rx="0.8" stroke-width="0.5"/><path class="sc-st-line" d="M-2.5 -2.5 L2.5 -2.5 M-2.5 -0.5 L2.5 -0.5 M-2.5 1.5 L1 1.5" stroke-width="0.6"/></g>`;
}

export function mug(x: number, y: number, cls = 'sc-c-terra'): string {
  return `<g transform="translate(${x} ${y})"><circle class="${cls}" r="2.4"/><circle class="sc-c-coffee" r="1.5"/></g>`;
}

export function stopwatch(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><rect class="sc-c-ink" x="-1" y="-6.6" width="2" height="2" rx="0.5"/><circle class="sc-c-paper sc-st-ink" r="4.6" stroke-width="1"/><path class="sc-st-accent" d="M0 0 L0 -3.2 M0 0 L2.2 1.2" stroke-width="1" stroke-linecap="round"/></g>`;
}

export function plant(x: number, y: number, s = 1): string {
  return `<g transform="translate(${x} ${y}) scale(${s})">
  <ellipse class="sc-shadow" cx="1" cy="7" rx="8" ry="2.6"/>
  <path class="sc-c-pot" d="M-5 1 L5 1 L4 7 L-4 7 Z"/>
  <circle class="sc-c-leaf-d" cx="-3.6" cy="-2.4" r="4.4"/>
  <circle class="sc-c-leaf-d" cx="3.8" cy="-2" r="4.2"/>
  <circle class="sc-c-leaf" cx="0" cy="-5.6" r="4.8"/>
  <circle class="sc-c-leaf" cx="-2.2" cy="-1" r="3.2"/>
</g>`;
}

export function chartBoard(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})">
  <path class="sc-st-wood" d="M-7 9 L-4 -2 M7 9 L4 -2" stroke-width="1.4" stroke-linecap="round"/>
  <rect class="sc-c-paper sc-st-line" x="-9" y="-14" width="18" height="13" rx="1.2" stroke-width="0.6"/>
  <rect class="sc-c-sage" x="-6" y="-6" width="3" height="3.6"/>
  <rect class="sc-c-mustard" x="-1.5" y="-9" width="3" height="6.6"/>
  <rect class="sc-c-accent" x="3" y="-11.5" width="3" height="9.1"/>
</g>`;
}

export function lamp(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><circle class="sc-c-lamp-light" r="9"/><circle class="sc-c-mustard" r="3.2"/><circle class="sc-c-paper" r="1.4"/></g>`;
}

export function trophy(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><path class="sc-c-mustard" d="M-3 -4 L3 -4 L2.4 0 C2 1.6 -2 1.6 -2.4 0 Z"/><rect class="sc-c-mustard" x="-0.7" y="1" width="1.4" height="2"/><rect class="sc-wood-d" x="-2.4" y="3" width="4.8" height="1.6" rx="0.4"/></g>`;
}

/** Shelf against a wall with file boxes; (x, y) top-left. */
export function shelf(x: number, y: number, w: number): string {
  const boxes: string[] = [];
  const cls = ['sc-c-folder', 'sc-c-steel-l', 'sc-c-folder-d', 'sc-c-paper', 'sc-c-folder'];
  for (let i = 0, bx = x + 3; bx + 9 < x + w; i++, bx += 11) {
    boxes.push(`<rect class="${cls[i % cls.length]} sc-st-line" x="${bx}" y="${y + 2}" width="9" height="8" rx="0.8" stroke-width="0.5"/>`);
  }
  return `<g><rect class="sc-shadow" x="${x + 1}" y="${y + 2}" width="${w}" height="12" rx="1.5"/><rect class="sc-wood-d" x="${x}" y="${y}" width="${w}" height="12" rx="1.5"/>${boxes.join('')}</g>`;
}

export function sofa(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})">
  <rect class="sc-shadow" x="-15" y="-9" width="32" height="26" rx="6"/>
  <rect class="sc-c-sofa-d" x="-16" y="-12" width="32" height="26" rx="6"/>
  <rect class="sc-c-sofa" x="-12" y="-6" width="24" height="17" rx="4"/>
</g>`;
}

export function rug(x: number, y: number, w: number, h: number, cls = 'sc-c-rug'): string {
  return `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="5"/><rect class="sc-st-rug" fill="none" x="${x + 3}" y="${y + 3}" width="${w - 6}" height="${h - 6}" rx="3.5" stroke-width="0.8" stroke-dasharray="2 2"/>`;
}

export function waterCooler(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><ellipse class="sc-shadow" cx="1" cy="8" rx="7" ry="2.4"/><rect class="sc-c-paper sc-st-line" x="-5" y="-2" width="10" height="10" rx="1.6" stroke-width="0.6"/><circle class="sc-c-water" cx="0" cy="-5" r="5"/><circle class="sc-c-paper" cx="-1.6" cy="-6.4" r="1.2" opacity="0.7"/></g>`;
}

/** A magnifying glass lying on a desk (search desk). */
export function searchGlass(x: number, y: number): string {
  return `<g transform="translate(${x} ${y}) rotate(-35)"><rect class="sc-wood-d" x="-1.1" y="3.6" width="2.2" height="6" rx="1"/><circle class="sc-c-glow-soft" r="4.2"/><circle class="sc-st-ink" fill="none" r="4.2" stroke-width="1.2"/></g>`;
}
