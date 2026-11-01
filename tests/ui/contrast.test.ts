import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../src/ui/styles.css'), 'utf8');

/** Body of the first `:root {` block found at or after `from`. */
function rootBlock(from: number): string {
  const start = css.indexOf(':root {', from);
  if (start < 0) throw new Error('no :root block');
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

function vars(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const light = vars(rootBlock(0));
const darkAt = css.indexOf('@media (prefers-color-scheme: dark)');
const dark = { ...light, ...vars(rootBlock(darkAt)) };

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

// [text token, surface token, where it is used]
const PAIRS: [string, string, string][] = [
  ['ui-ink', 'ui-bg', 'body text on the page'],
  ['ui-muted', 'ui-bg', 'secondary text on the page'],
  ['ui-ink', 'ui-card', 'text in cards'],
  ['ui-muted', 'ui-card', 'hints in cards'],
  ['ui-ink', 'ui-field', 'text typed in fields'],
  ['ui-on-accent', 'ui-accent', 'primary button'],
  ['ui-accent-ink', 'ui-card', 'links, secondary buttons'],
  ['ui-err-ink', 'ui-err-bg', 'error messages'],
  ['ui-err-ink', 'ui-card', 'inline file errors'],
  ['ui-warn-ink', 'ui-warn-bg', 'no-key banner, notes'],
  ['ui-ok-ink', 'ui-card', 'key test success'],
  ['ui-chip-ink', 'ui-chip-bg', 'missing keyword chips'],
  ['ui-mark-ink', 'ui-mark-bg', 'placeholders in the preview'],
  ['ui-ink', 'ui-hero', 'hero text'],
  ['ui-ink', 'ui-accent-soft', 'selected model card'],
  ['ui-muted', 'ui-accent-soft', 'selected model card description'],
];

describe('UI colour contrast (WCAG AA, 4.5:1)', () => {
  for (const [theme, v] of [
    ['light', light],
    ['dark', dark],
  ] as const) {
    for (const [text, surface, where] of PAIRS) {
      it(`${theme}: ${text} on ${surface} (${where})`, () => {
        expect(v[text], text).toBeDefined();
        expect(v[surface], surface).toBeDefined();
        expect(contrast(v[text], v[surface])).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it('the dark block really overrides the light tokens', () => {
    expect(darkAt).toBeGreaterThan(0);
    expect(dark['ui-bg']).not.toBe(light['ui-bg']);
    expect(dark['ui-ink']).not.toBe(light['ui-ink']);
  });
});

/** `color-mix(in srgb, fg W%, transparent)` painted over an opaque backdrop. */
function mix(fg: string, backdrop: string, w: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) => Math.round(ch(fg, i) * w + ch(backdrop, i) * (1 - w)).toString(16).padStart(2, '0'))
    .join('')}`;
}

describe('gauge bars (WCAG non-text contrast, 3:1 against the track)', () => {
  for (const [theme, v] of [
    ['light', light],
    ['dark', dark],
  ] as const) {
    it(`${theme}: full bar on its track`, () => {
      expect(contrast(v['ui-bar-full'], v['ui-bar'])).toBeGreaterThanOrEqual(3);
    });
    it(`${theme}: partial bar, both stripes, on its track`, () => {
      expect(contrast(v['ui-bar-partial'], v['ui-bar'])).toBeGreaterThanOrEqual(3);
      // The second stripe is the colour at 75 % over the track (styles.css).
      expect(contrast(mix(v['ui-bar-partial'], v['ui-bar'], 0.75), v['ui-bar'])).toBeGreaterThanOrEqual(3);
    });
  }
});
