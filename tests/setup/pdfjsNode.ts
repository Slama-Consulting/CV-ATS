// Vitest runs in Node: pdf.js needs its worker in-process and a file URL for the
// standard fonts. These Node-only imports live here, never in src/ (M-9).
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { setPdfjsLoader } from '../../src/core/extract';

setPdfjsLoader(async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  const dir = createRequire(import.meta.url).resolve('pdfjs-dist/package.json').replace(/package\.json$/, '');
  return { pdfjs, documentOptions: { standardFontDataUrl: pathToFileURL(`${dir}standard_fonts/`).href } };
});
