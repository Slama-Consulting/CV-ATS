import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../src/scene/scene.css'), 'utf8');

/** Body of the first `.scene {` block found at or after `from`. */
function sceneBlock(from: number): string {
  const start = css.indexOf('.scene {', from);
  if (start < 0) throw new Error('no .scene block');
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

function vars(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const light = vars(sceneBlock(0));
const dark = { ...light, ...vars(sceneBlock(css.indexOf('@media (prefers-color-scheme: dark)'))) };

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`not a #rrggbb colour: ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** An rgba() surface composited over an opaque #rrggbb backdrop. */
function over(rgba: string, backdrop: string): string {
  const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(rgba);
  if (!m) return rgba;
  const a = Number(m[4]);
  const bg = [1, 3, 5].map((i) => parseInt(backdrop.slice(i, i + 2), 16));
  return `#${[1, 2, 3]
    .map((k, i) => Math.round(Number(m[k]) * a + bg[i] * (1 - a)).toString(16).padStart(2, '0'))
    .join('')}`;
}

// The caption sits under the plan, on the app page background (src/ui/styles.css).
const uiCss = readFileSync(resolve(__dirname, '../../src/ui/styles.css'), 'utf8');
function uiBg(from: number): string {
  const start = uiCss.indexOf(':root {', from);
  const block = uiCss.slice(start, uiCss.indexOf('}', start));
  const m = /--ui-bg\s*:\s*([^;]+);/.exec(block);
  if (!m) throw new Error('no --ui-bg');
  return m[1].trim();
}
const host = { light: uiBg(0), dark: uiBg(uiCss.indexOf('@media (prefers-color-scheme: dark)')) };

const ROOM_TINTS = [
  'reception', 'ats', 'recruiter', 'managerCeo', 'colleagueRival', 'reportScore', 'writer', 'archive',
  // search mode desks (src/scene/searchEvents.ts)
  'search', 'links', 'scoring', 'lounge',
];

// [text token, surface token, where it is used]
const PAIRS: [string, string, string][] = [
  ['sc-on-paper', 'sc-paper', 'ticker lines, question bubble'],
  ['sc-key-pill-ink', 'sc-paper', '"key required" pill'],
  ['sc-key-ink', 'sc-key-floor', 'needs_key room name and subtitle'],
  ['sc-on-err', 'sc-err-pill', 'error pill'],
  ['sc-on-ok', 'sc-ok-pill', '"CV ready" badge'],
  ...ROOM_TINTS.map((r): [string, string, string] => ['sc-ink', `rt-${r}`, `room name on ${r}`]),
  ...ROOM_TINTS.map((r): [string, string, string] => ['sc-muted', `rt-${r}`, `.sc-sub subtitle on ${r}`]),
  ['sc-muted', 'rt-archive', 'archive room name'],
  ['sc-ink', 'sc-err-soft', 'room name of a room in error'],
  ['sc-muted', 'sc-err-soft', 'subtitle of a room in error'],
];

describe('scene colour contrast (WCAG AA, 4.5:1)', () => {
  for (const [theme, v] of [
    ['light', light],
    ['dark', dark],
  ] as const) {
    for (const [text, surface, where] of PAIRS) {
      it(`${theme}: ${text} on ${surface} (${where})`, () => {
        expect(v[text], text).toBeDefined();
        expect(v[surface], surface).toBeDefined();
        // Translucent surfaces (sc-err-soft) are painted over the floor.
        expect(contrast(v[text], over(v[surface], v['sc-floor']))).toBeGreaterThanOrEqual(4.5);
      });
    }
    it(`${theme}: sc-muted caption lines on the host page background`, () => {
      expect(contrast(v['sc-muted'], host[theme])).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('the dark block really overrides the light tokens', () => {
    expect(dark['sc-paper']).not.toBe(light['sc-paper']);
    expect(dark['sc-key-ink']).not.toBe(light['sc-key-ink']);
  });
});
