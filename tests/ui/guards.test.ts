import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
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
const SRC = resolve(__dirname, '../../src');
const allSources = files(SRC).filter((p) => p.endsWith('.ts'));

/** Every way to turn a string into markup (a read of outerHTML is not one: only an assignment). */
const MARKUP_SINK = /\binnerHTML\b|\bouterHTML\s*=(?!=)|\binsertAdjacentHTML\b|\bdocument\.write(?:ln)?\b|\bcreateContextualFragment\b|\bsrcdoc\b|\bDOMParser\s*\(/g;

/** The markup sinks of one source text, in order. */
function markupSinks(src: string): string[] {
  return (src.match(MARKUP_SINK) ?? []).map((m) => m.replace(/\s+/g, ''));
}

/**
 * The only files allowed a markup sink, with the exact list of their sinks (one more use in an
 * allowed file fails too). Each entry is justified; nothing else in src/ is allowed.
 */
const ALLOWED_SINKS: Record<string, string[]> = {
  // staticGroup(): constant SVG markup written in the source (figures.ts, room art); never event text.
  'scene/floorplan.ts': ['innerHTML'],
  // The secretary figure and its folder: constant SVG markup written in the source.
  'scene/secretary.ts': ['innerHTML', 'innerHTML'],
  // The PDF export parses the renderer's own HTML in an inert DOMParser document, then copies it
  // node by node through a tag / attribute allow-list (it is never inserted as markup).
  'ui/pdfExport.ts': ['DOMParser('],
};

/** Files whose sinks are not exactly the allowed ones, as "file: sink, sink". */
function violations(found: Record<string, string[]>): string[] {
  return Object.entries(found)
    .filter(([file, hits]) => (ALLOWED_SINKS[file] ?? []).join() !== hits.join())
    .map(([file, hits]) => `${file}: ${hits.join(', ')}`);
}

const relSrc = (f: string): string => relative(SRC, f).split(sep).join('/');

describe('markup sinks across src/ (the whole app, not only src/ui)', () => {
  it('the scanner sees every sink form, and only assignments of outerHTML', () => {
    expect(markupSinks('el.innerHTML = data;')).toEqual(['innerHTML']);
    expect(markupSinks('el.outerHTML = data; const x = el.outerHTML; if (a.outerHTML == b) {}')).toEqual(['outerHTML=']);
    expect(markupSinks("el.insertAdjacentHTML('beforeend', s); document.write(s); document.writeln(s)")).toEqual([
      'insertAdjacentHTML',
      'document.write',
      'document.writeln',
    ]);
    expect(markupSinks('range.createContextualFragment(s); frame.srcdoc = s; new DOMParser ().parseFromString(s)')).toEqual([
      'createContextualFragment',
      'srcdoc',
      'DOMParser(',
    ]);
    expect(markupSinks('const myinnerHTMLish = el.textContent; // DOMParser is mentioned, not called')).toEqual([]);
  });

  it('the allow-list check flags a new file, an extra use in an allowed file, and passes the allowed set', () => {
    expect(violations(ALLOWED_SINKS)).toEqual([]);
    expect(violations({ ...ALLOWED_SINKS, 'ui/screens/jobsOffers.ts': markupSinks('row.innerHTML = listing.title;') })).toEqual([
      'ui/screens/jobsOffers.ts: innerHTML',
    ]);
    expect(violations({ ...ALLOWED_SINKS, 'scene/floorplan.ts': ['innerHTML', 'innerHTML'] })).toEqual(['scene/floorplan.ts: innerHTML, innerHTML']);
    expect(violations({ 'search/report.ts': markupSinks('document.body.insertAdjacentHTML("beforeend", report)') })).toEqual([
      'search/report.ts: insertAdjacentHTML',
    ]);
  });

  it('scans every TypeScript file under src/, including the scene and the search code', () => {
    const rel = allSources.map(relSrc);
    for (const must of ['ui/app.ts', 'scene/floorplan.ts', 'scene/secretary.ts', 'search/orchestrator.ts', 'dossier/letter.ts', 'main.ts']) {
      expect(rel).toContain(must);
    }
  });

  it('no file outside the allow-list has a markup sink; allowed files have exactly their listed ones', () => {
    const found: Record<string, string[]> = {};
    for (const f of allSources) {
      const hits = markupSinks(readFileSync(f, 'utf8'));
      if (hits.length > 0) found[relSrc(f)] = hits;
    }
    expect(violations(found)).toEqual([]);
    // and the allow-list holds nothing stale
    expect(found).toEqual(ALLOWED_SINKS);
  });
});

describe('src/ui static guards', () => {
  it('finds the UI sources', () => {
    expect(sources.length).toBeGreaterThan(5);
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
