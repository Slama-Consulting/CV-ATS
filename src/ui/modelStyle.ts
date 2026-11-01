// Maps a validated ModelStyle to a fixed set of CSS custom properties.
// Nothing from the model is ever written as CSS text: every key comes from a
// fixed allow-list and every value must be a #rrggbb colour, one of the local
// font stacks below (no url(), no @import, no web fonts), or "1" / "2".
import type { BodyFont, HeadingFont, ModelStyle } from '../ai/modelCv';
import { HEX_COLOR, darkenToContrast, safePalette } from '../core/color';

export const FONT_STACKS: Readonly<Record<HeadingFont, string>> = {
  serif: "Georgia, Cambria, 'Times New Roman', Times, serif",
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
  mono: "ui-monospace, 'Cascadia Mono', Menlo, Consolas, monospace",
  display: "'Arial Black', 'Segoe UI Black', Impact, sans-serif",
};

const FONT_VALUES = new Set(Object.values(FONT_STACKS));
const isColor = (v: string) => HEX_COLOR.test(v);
const isFont = (v: string) => FONT_VALUES.has(v);

const RULES: Readonly<Record<string, (v: string) => boolean>> = {
  '--cv-accent': isColor,
  '--cv-rule': isColor,
  '--cv-heading-font': isFont,
  '--cv-body-font': isFont,
  '--cv-columns': (v) => v === '1' || v === '2',
};

export const STYLE_VAR_KEYS: readonly string[] = Object.keys(RULES);

/** The CV sheet is white in both themes and in print. */
const SHEET = '#ffffff';
const TEXT_CONTRAST = 4.5;

/** Keeps only allow-listed keys whose value passes that key's check. */
export function sanitizeStyleVars(vars: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof vars !== 'object' || vars === null) return out;
  for (const [k, v] of Object.entries(vars as Record<string, unknown>)) {
    if (!Object.prototype.hasOwnProperty.call(RULES, k) || typeof v !== 'string') continue;
    if (RULES[k](v)) out[k] = v;
  }
  return out;
}

function stack(f: unknown, allowed: readonly string[]): string {
  return typeof f === 'string' && allowed.includes(f) ? FONT_STACKS[f as HeadingFont] : FONT_STACKS.sans;
}

/** Style → sanitized CSS variables (accent darkened to read on the white sheet). */
export function styleVars(style: ModelStyle): Record<string, string> {
  const palette = safePalette(style?.palette);
  const headingFonts: readonly HeadingFont[] = ['serif', 'sans', 'mono', 'display'];
  const bodyFonts: readonly BodyFont[] = ['serif', 'sans'];
  return sanitizeStyleVars({
    '--cv-accent': darkenToContrast(palette[0], SHEET, TEXT_CONTRAST),
    '--cv-rule': palette[1],
    '--cv-heading-font': stack(style?.fonts?.heading, headingFonts),
    '--cv-body-font': stack(style?.fonts?.body, bodyFonts),
    '--cv-columns': style?.columns === 2 ? '2' : '1',
  });
}

/** Writes the given (re-sanitized) variables on an element, replacing earlier ones. */
export function setStyleVars(root: HTMLElement, vars: Record<string, string>): void {
  const safe = sanitizeStyleVars(vars);
  for (const k of STYLE_VAR_KEYS) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(safe)) root.style.setProperty(k, v);
  root.classList.add('cv-model');
  if (safe['--cv-columns']) root.dataset.columns = safe['--cv-columns'];
  else delete root.dataset.columns;
}

/** Styles a preview / print root after the model. */
export function applyModelStyle(root: HTMLElement, style: ModelStyle): void {
  setStyleVars(root, styleVars(style));
}
