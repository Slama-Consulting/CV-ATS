// Small colour helpers for #rrggbb strings (model palettes, contrast checks).

export const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function rgb(hex: string): [number, number, number] {
  if (!HEX_COLOR.test(hex)) throw new Error(`not a #rrggbb colour: ${hex}`);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function toHex(c: [number, number, number]): string {
  return `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
}

/** WCAG relative luminance. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** HSL saturation and lightness, both 0 to 1. */
export function saturationLightness(hex: string): { s: number; l: number } {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { s, l };
}

/** Darkens `hex` towards black until it reaches `ratio` against `bg` (black at worst). */
export function darkenToContrast(hex: string, bg: string, ratio: number): string {
  const c = rgb(hex);
  for (let i = 0; i <= 20; i++) {
    const k = 1 - i * 0.05;
    const out = toHex([c[0] * k, c[1] * k, c[2] * k]);
    if (contrast(out, bg) >= ratio) return out;
  }
  return '#000000';
}

/** Sober fallback palette, used when a model palette has fewer than 3 valid colours. */
export const DEFAULT_PALETTE: readonly string[] = ['#2e3a46', '#8b97a3', '#e6eaee'];

/** Keeps valid #rrggbb entries (lowercased, at most 5); fewer than 3 → the default palette. */
export function safePalette(p: unknown): string[] {
  const ok = Array.isArray(p)
    ? p.filter((c): c is string => typeof c === 'string' && HEX_COLOR.test(c)).map((c) => c.toLowerCase())
    : [];
  return ok.length >= 3 ? ok.slice(0, 5) : [...DEFAULT_PALETTE];
}
