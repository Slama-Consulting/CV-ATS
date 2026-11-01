// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { ModelStyle } from '../../src/ai/modelCv';
import { contrast } from '../../src/core/color';
import { FONT_STACKS, STYLE_VAR_KEYS, applyModelStyle, sanitizeStyleVars, styleVars } from '../../src/ui/modelStyle';

const STYLE: ModelStyle = {
  columns: 2,
  palette: ['#1f3a5f', '#8a9bb0', '#e9eef4'],
  fonts: { heading: 'serif', body: 'sans' },
  sectionOrder: ['Expérience'],
  tone: '',
  maxWords: 500,
};

function customProps(el: HTMLElement): string[] {
  return Array.from({ length: el.style.length }, (_, i) => el.style.item(i));
}

describe('applyModelStyle', () => {
  it('sets only allow-listed custom properties and the data-columns attribute', () => {
    const root = document.createElement('div');
    applyModelStyle(root, STYLE);
    const props = customProps(root);
    expect(props.length).toBeGreaterThan(0);
    for (const p of props) expect(STYLE_VAR_KEYS).toContain(p);
    expect(root.style.getPropertyValue('--cv-heading-font')).toBe(FONT_STACKS.serif);
    expect(root.style.getPropertyValue('--cv-body-font')).toBe(FONT_STACKS.sans);
    expect(root.style.getPropertyValue('--cv-columns')).toBe('2');
    expect(root.dataset.columns).toBe('2');
    expect(root.classList.contains('cv-model')).toBe(true);
  });

  it('neutralises a forged style that skipped the validator', () => {
    const root = document.createElement('div');
    const forged = {
      ...STYLE,
      columns: 3,
      palette: ['#fff;} body{display:none', 'url(javascript:x)', 'red'],
      fonts: { heading: "x'; } * { display:none } .a{font-family:'", body: 'url(evil.woff)' },
    } as unknown as ModelStyle;
    applyModelStyle(root, forged);
    for (const p of customProps(root)) expect(STYLE_VAR_KEYS).toContain(p);
    const attr = root.getAttribute('style') ?? '';
    expect(attr).not.toMatch(/url\(|display\s*:\s*none|javascript/i);
    expect(root.style.getPropertyValue('--cv-heading-font')).toBe(FONT_STACKS.sans);
    expect(root.dataset.columns).toBe('1');
  });

  it('darkens a pale accent until heading text reads on the white sheet', () => {
    const root = document.createElement('div');
    applyModelStyle(root, { ...STYLE, palette: ['#ffee00', '#ffffff', '#fafafa'] });
    const accent = root.style.getPropertyValue('--cv-accent');
    expect(accent).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrast(accent, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('replaces the previous style when applied again', () => {
    const root = document.createElement('div');
    applyModelStyle(root, STYLE);
    applyModelStyle(root, { ...STYLE, columns: 1 });
    expect(root.dataset.columns).toBe('1');
    expect(root.style.getPropertyValue('--cv-columns')).toBe('1');
  });
});

describe('sanitizeStyleVars', () => {
  it('keeps only allow-listed keys with valid values', () => {
    const out = sanitizeStyleVars({
      '--cv-accent': '#123456',
      '--cv-rule': '#fff;} body{display:none',
      '--cv-heading-font': FONT_STACKS.display,
      '--cv-body-font': 'Comic Sans; } x {',
      '--cv-columns': '3',
      color: 'red',
      'background-image': 'url(x)',
      '--x': '#123456',
    });
    expect(out).toEqual({ '--cv-accent': '#123456', '--cv-heading-font': FONT_STACKS.display });
  });

  it('rejects a colour with a trailing newline', () => {
    expect(sanitizeStyleVars({ '--cv-accent': '#aabbcc\n', '--cv-rule': '#aabbcc\n;x:y' })).toEqual({});
  });

  it('maps the display heading font to the exact local stack, with no url() or @import', () => {
    const v = styleVars({ ...STYLE, fonts: { heading: 'display', body: 'serif' } });
    expect(v['--cv-heading-font']).toBe(FONT_STACKS.display);
    expect(v['--cv-heading-font']).toBe("'Arial Black', 'Segoe UI Black', Impact, sans-serif");
    expect(v['--cv-body-font']).toBe(FONT_STACKS.serif);
    for (const val of Object.values(v)) expect(val).not.toMatch(/url\(|@import|;|\{|\}/i);
  });

  it('ignores non-objects and non-string values', () => {
    expect(sanitizeStyleVars(null)).toEqual({});
    expect(sanitizeStyleVars({ '--cv-accent': 12 } as unknown as Record<string, string>)).toEqual({});
  });

  it('styleVars always passes its own sanitizer', () => {
    const v = styleVars(STYLE);
    expect(sanitizeStyleVars(v)).toEqual(v);
  });
});
