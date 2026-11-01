import type { ExtractedDoc } from '../types';

export const MAX_PAGES = 10;
const MIN_USEFUL_CHARS = 50;
const RENDER_SCALE = 1.5;

export class ExtractError extends Error {
  kind: 'too_long' | 'unsupported';
  pages?: number;
  constructor(kind: 'too_long' | 'unsupported', pages?: number) {
    super(kind);
    this.name = 'ExtractError';
    this.kind = kind;
    this.pages = pages;
  }
}

/** Renders one pdf.js page to a data URL at `scale`. Injectable so tests need no canvas. */
export type PageRenderer = (page: unknown, scale: number) => Promise<string>;

/** Longest rendered edge in pixels: a poster-size PDF page must not become a huge canvas. */
export const MAX_RENDER_EDGE = 1568;

type ViewportPage = { getViewport(o: { scale: number }): { width: number; height: number } };

/** RENDER_SCALE, reduced so that the page's long edge stays <= MAX_RENDER_EDGE pixels. */
export function pageScale(page: unknown): number {
  const v = (page as ViewportPage).getViewport({ scale: 1 });
  const edge = Math.max(v.width, v.height);
  if (!(edge > 0)) return RENDER_SCALE;
  return Math.min(RENDER_SCALE, MAX_RENDER_EDGE / edge);
}

export interface ExtractDeps {
  renderPage?: PageRenderer;
}

function build(text: string, pages: number): ExtractedDoc {
  const trimmed = text.trim();
  return { text: trimmed, pages, hasText: trimmed.replace(/\s/g, '').length >= MIN_USEFUL_CHARS };
}

export function extractFromText(text: string): ExtractedDoc {
  return build(text, 1);
}

const browserRenderer: PageRenderer = async (page, scale) => {
  const p = page as {
    getViewport(o: { scale: number }): { width: number; height: number };
    render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown; canvas: HTMLCanvasElement }): { promise: Promise<void> };
  };
  const viewport = p.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const canvasContext = canvas.getContext('2d')!;
  await p.render({ canvasContext, viewport, canvas }).promise;
  return canvas.toDataURL('image/jpeg', 0.8);
};

const NODE_WORKER = 'pdfjs-dist/legacy/build/pdf.worker.mjs'; // kept out of the browser bundle

let pdfjsPromise: Promise<typeof import('pdfjs-dist/legacy/build/pdf.mjs')> | undefined;

function loadPdfjs() {
  pdfjsPromise ??= (async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    if (typeof document === 'undefined') {
      // Node (Vitest): run the worker in-process.
      (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await import(
        /* @vite-ignore */ NODE_WORKER
      );
    } else {
      const url = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
      pdfjs.GlobalWorkerOptions.workerSrc = url;
    }
    return pdfjs;
  })();
  return pdfjsPromise;
}

const Y_BREAK = 3; // points: a larger vertical jump is a new line

function joinItems(items: ReadonlyArray<unknown>): string {
  let out = '';
  let lastY: number | undefined;
  for (const raw of items) {
    const it = raw as { str?: string; hasEOL?: boolean; transform?: number[] };
    if (typeof it.str !== 'string') continue;
    const y = it.transform?.[5];
    if (out && !out.endsWith('\n') && lastY !== undefined && y !== undefined && Math.abs(y - lastY) > Y_BREAK) {
      out += '\n';
    }
    out += it.str;
    if (y !== undefined) lastY = y;
    out += it.hasEOL ? '\n' : ' ';
  }
  return out;
}

function normalize(text: string): string {
  return text
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function nodeOptions(): Promise<{ standardFontDataUrl?: string }> {
  if (typeof document !== 'undefined') return {};
  const { pathToFileURL } = await import('node:url');
  const { createRequire } = await import('node:module');
  const dir = createRequire(import.meta.url).resolve('pdfjs-dist/package.json').replace(/package\.json$/, '');
  return { standardFontDataUrl: pathToFileURL(dir + 'standard_fonts/').href };
}

async function extractPdf(file: File, deps: ExtractDeps): Promise<ExtractedDoc> {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data, ...(await nodeOptions()) });
  const pdf = await task.promise;
  try {
    const pages = pdf.numPages;
    if (pages > MAX_PAGES) throw new ExtractError('too_long', pages);
    const parts: string[] = [];
    for (let i = 1; i <= pages; i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      parts.push(joinItems(content.items));
    }
    const doc = build(normalize(parts.join('\n')), pages);
    if (!doc.hasText) {
      const render = deps.renderPage ?? browserRenderer;
      doc.images = [];
      for (let i = 1; i <= Math.min(pages, MAX_PAGES); i++) {
        const page = await pdf.getPage(i);
        doc.images.push(await render(page, pageScale(page)));
      }
    }
    return doc;
  } finally {
    await task.destroy();
  }
}

/**
 * Renders the first `max` pages of a PDF to image data URLs, whether or not the
 * PDF has text (used for model CVs, where the look matters, not the text).
 * The 10-page limit does not apply: only the first pages are ever rendered.
 */
export async function renderPages(file: File, opts: { max: number }, deps: ExtractDeps = {}): Promise<string[]> {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data, ...(await nodeOptions()) });
  const pdf = await task.promise;
  try {
    const render = deps.renderPage ?? browserRenderer;
    const images: string[] = [];
    for (let i = 1; i <= Math.min(pdf.numPages, Math.max(0, opts.max)); i++) {
      const page = await pdf.getPage(i);
      images.push(await render(page, pageScale(page)));
    }
    return images;
  } finally {
    await task.destroy();
  }
}

async function extractDocx(file: File): Promise<ExtractedDoc> {
  const mammoth = await import('mammoth');
  const arrayBuffer = await file.arrayBuffer();
  // mammoth's Node build only accepts `buffer`; its browser build only `arrayBuffer`.
  const input = typeof document === 'undefined' ? { buffer: Buffer.from(arrayBuffer) } : { arrayBuffer };
  const { value } = await mammoth.extractRawText(input);
  return build(value, 1);
}

export async function extractDocument(file: File, deps: ExtractDeps = {}): Promise<ExtractedDoc> {
  const name = file.name.toLowerCase();
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return extractPdf(file, deps);
  if (
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    name.endsWith('.docx')
  ) {
    return extractDocx(file);
  }
  throw new ExtractError('unsupported');
}
