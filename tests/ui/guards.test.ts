import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const UI = resolve(__dirname, '../../src/ui');
const I18N = resolve(__dirname, '../../src/i18n');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const sources = files(UI).filter((p) => /\.(ts|css)$/.test(p));

describe('src/ui static guards', () => {
  it('finds the UI sources', () => {
    expect(sources.length).toBeGreaterThan(5);
  });

  // Allow-list of constant innerHTML uses: none. All DOM is built with
  // createElement/textContent so untrusted CV/model text can never become markup.
  const ALLOWED_INNER_HTML: string[] = [];

  it('never assigns HTML strings to the DOM', () => {
    for (const f of sources) {
      const src = readFileSync(f, 'utf8');
      const hits = src.match(/innerHTML|outerHTML\s*=|insertAdjacentHTML|document\.write|createContextualFragment/g) ?? [];
      const bad = hits.filter((h) => !ALLOWED_INNER_HTML.includes(h));
      expect(bad, f).toEqual([]);
    }
  });

  // CSS legitimately uses `100%` for sizes; the promise guard is for TS literals.
  it('never promises compatibility or ranking', () => {
    for (const f of sources.filter((p) => p.endsWith('.ts'))) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/100\s?%|top\s?3/i);
    }
  });

  it('i18n strings never promise compatibility or ranking either', () => {
    const dicts = files(I18N).filter((p) => p.endsWith('.ts'));
    expect(dicts.length).toBeGreaterThanOrEqual(2);
    for (const f of dicts) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/100\s?%|top\s?3/i);
    }
  });

  it('CSS generated text (content:) never promises either', () => {
    const css = files(resolve(__dirname, '../../src')).filter((p) => p.endsWith('.css'));
    expect(css.length).toBeGreaterThan(0);
    for (const f of css) {
      for (const m of readFileSync(f, 'utf8').matchAll(/content\s*:\s*([^;}]*)/g)) {
        expect(m[1], f).not.toMatch(/100\s?%|top\s?3/i);
      }
    }
  });

  it('never fetches the offer link', () => {
    for (const f of sources) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|window\.open\s*\(/);
    }
  });
});

describe('index.html Content-Security-Policy', () => {
  const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
  const csp = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i.exec(html)?.[1] ?? '';

  it('declares a CSP meta with the required directives', () => {
    for (const d of [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "connect-src 'self' https://api.anthropic.com",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
    ]) {
      expect(csp).toContain(d);
    }
    expect(csp).not.toMatch(/unsafe-eval/);
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  });
});
