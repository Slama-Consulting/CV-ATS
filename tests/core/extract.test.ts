import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  MAX_PAGES,
  ExtractError,
  estimatePages,
  extractDocument,
  extractFromText,
  getPdfjsLoader,
  MAX_RENDER_EDGE,
  pageScale,
  renderPages,
  setPdfjsLoader,
} from '../../src/core/extract';
import { PDFDocument } from 'pdf-lib';
import { textPdf, positionedPdf, scannedPdf, docxBytes, KNOWN_PHRASE } from '../fixtures/build';

const file = (data: Uint8Array, name: string, type: string) =>
  new File([data as BlobPart], name, { type });
const pdfFile = (d: Uint8Array) => file(d, 'cv.pdf', 'application/pdf');
const stub = { renderPage: async () => 'data:image/jpeg;base64,STUB' };

describe('extract', () => {
  it('exposes MAX_PAGES = 10', () => {
    expect(MAX_PAGES).toBe(10);
  });

  it('extracts text from a text PDF', async () => {
    const doc = await extractDocument(pdfFile(await textPdf(2)), stub);
    expect(doc.hasText).toBe(true);
    expect(doc.pages).toBe(2);
    expect(doc.text).toContain(KNOWN_PHRASE);
    expect(doc.images).toBeUndefined();
  });

  it('renders pages of a scanned PDF to images when asked', async () => {
    const doc = await extractDocument(pdfFile(await scannedPdf(2)), { ...stub, renderScanned: true });
    expect(doc.hasText).toBe(false);
    expect(doc.pages).toBe(2);
    expect(doc.images).toEqual(['data:image/jpeg;base64,STUB', 'data:image/jpeg;base64,STUB']);
  });

  it('limits scanned images to MAX_PAGES', async () => {
    const doc = await extractDocument(pdfFile(await scannedPdf(MAX_PAGES)), { ...stub, renderScanned: true });
    expect(doc.images).toHaveLength(MAX_PAGES);
  });

  it('renderPages renders the first pages even when the PDF has text', async () => {
    const images = await renderPages(pdfFile(await textPdf(3)), { max: 2 }, stub);
    expect(images).toEqual(['data:image/jpeg;base64,STUB', 'data:image/jpeg;base64,STUB']);
  });

  it('renderPages stops at the page count and ignores the 10-page limit', async () => {
    expect(await renderPages(pdfFile(await scannedPdf(1)), { max: 2 }, stub)).toHaveLength(1);
    expect(await renderPages(pdfFile(await textPdf(11)), { max: 2 }, stub)).toHaveLength(2);
  });

  it('pageScale keeps 1.5 for an A4 page and clamps a poster-size page to 1568 px', () => {
    const page = (w: number, hgt: number) => ({ getViewport: ({ scale }: { scale: number }) => ({ width: w * scale, height: hgt * scale }) });
    expect(pageScale(page(595, 842))).toBe(1.5);
    const s = pageScale(page(5000, 7000));
    expect(MAX_RENDER_EDGE).toBe(1568);
    expect(7000 * s).toBeLessThanOrEqual(1568);
    expect(7000 * s).toBeGreaterThan(1560);
  });

  it('renderPages hands the renderer a clamped scale for a poster-size PDF', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage([5000, 7000]);
    const scales: number[] = [];
    await renderPages(pdfFile(await pdf.save()), { max: 2 }, {
      renderPage: async (_p, scale) => {
        scales.push(scale);
        return 'data:image/jpeg;base64,STUB';
      },
    });
    expect(scales).toHaveLength(1);
    expect(7000 * scales[0]).toBeLessThanOrEqual(1568);
  });

  it('extracts text from a DOCX', async () => {
    const doc = await extractDocument(
      file(await docxBytes(), 'cv.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    );
    expect(doc.hasText).toBe(true);
    expect(doc.text).toContain(KNOWN_PHRASE);
  });

  it('throws too_long with the page count above MAX_PAGES', async () => {
    const err = await extractDocument(pdfFile(await textPdf(11)), stub).catch((e) => e);
    expect(err).toBeInstanceOf(ExtractError);
    expect(err.kind).toBe('too_long');
    expect(err.pages).toBe(11);
  });

  it('throws unsupported for other file types', async () => {
    const err = await extractDocument(file(new Uint8Array([1, 2]), 'cv.png', 'image/png')).catch((e) => e);
    expect(err).toBeInstanceOf(ExtractError);
    expect(err.kind).toBe('unsupported');
  });

  it('keeps a line break between items at different y positions', async () => {
    const doc = await extractDocument(
      pdfFile(await positionedPdf([
        { text: 'EXPERIENCE PROFESSIONNELLE', x: 40, y: 700 },
        { text: 'Developpeur web chez Acme Corporation depuis 2015', x: 40, y: 680 },
      ])),
    );
    expect(doc.text).toBe('EXPERIENCE PROFESSIONNELLE\nDeveloppeur web chez Acme Corporation depuis 2015');
  });

  it('keeps items on the same line together', async () => {
    const doc = await extractDocument(
      pdfFile(await positionedPdf([
        { text: 'Jean Dupont', x: 40, y: 700 },
        { text: 'jean.dupont@example.com', x: 300, y: 700 },
        { text: 'Developpeur web chez Acme Corporation depuis 2015', x: 40, y: 660 },
      ])),
    );
    expect(doc.text.split('\n')).toHaveLength(2);
    expect(doc.text.split('\n')[0]).toBe('Jean Dupont jean.dupont@example.com');
  });

  it('extractFromText flags short text as no text', () => {
    expect(extractFromText('court')).toMatchObject({ pages: 1, hasText: false });
    const long = 'x'.repeat(60);
    expect(extractFromText(long)).toEqual({ text: long, pages: 1, hasText: true });
  });
});

describe('M-4: scanned CV pages are not rendered by default', () => {
  it('extractDocument does not call the renderer unless asked', async () => {
    const renderPage = vi.fn(async () => 'data:image/jpeg;base64,STUB');
    const doc = await extractDocument(pdfFile(await scannedPdf(2)), { renderPage });
    expect(doc.hasText).toBe(false);
    expect(doc.images).toBeUndefined();
    expect(renderPage).not.toHaveBeenCalled();
  });
});

describe('M-1: page estimate for pasted text and DOCX', () => {
  const words = (n: number) => Array.from({ length: n }, (_, i) => `mot${i}`).join(' ');

  it('estimatePages: about 450 words per page, at least 1', () => {
    expect(estimatePages('')).toBe(1);
    expect(estimatePages(words(450))).toBe(1);
    expect(estimatePages(words(451))).toBe(2);
    expect(estimatePages(words(1400))).toBe(4);
  });

  it('extractFromText uses the estimate, so a long pasted CV can be flagged as too long', () => {
    expect(extractFromText(words(1400)).pages).toBe(4);
    expect(extractFromText(words(100)).pages).toBe(1);
  });

  it('a DOCX gets an estimated page count', async () => {
    const doc = await extractDocument(
      file(await docxBytes(), 'cv.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    );
    expect(doc.pages).toBe(estimatePages(doc.text));
  });
});

describe('M-5 / M-6: pdf.js loading', () => {
  const real = getPdfjsLoader();
  afterEach(() => setPdfjsLoader(real));

  it('a failed pdf.js chunk import is not cached: the next extraction retries and succeeds', async () => {
    let n = 0;
    setPdfjsLoader(async () => {
      n += 1;
      if (n === 1) throw new TypeError('Failed to fetch dynamically imported module');
      return real();
    });
    await expect(extractDocument(pdfFile(await textPdf(1)), stub)).rejects.toThrow(/Failed to fetch/);
    const doc = await extractDocument(pdfFile(await textPdf(1)), stub);
    expect(doc.text).toContain(KNOWN_PHRASE);
    expect(n).toBe(2);
  });

  it('getDocument is called with isEvalSupported: false (CV and model paths)', async () => {
    const seen: Array<Record<string, unknown>> = [];
    setPdfjsLoader(async () => {
      const rt = await real();
      const pdfjs = new Proxy(rt.pdfjs, {
        get(target, prop, recv) {
          if (prop === 'getDocument') {
            return (o: Record<string, unknown>) => {
              seen.push(o);
              return target.getDocument(o as never);
            };
          }
          return Reflect.get(target, prop, recv);
        },
      });
      return { ...rt, pdfjs };
    });
    await extractDocument(pdfFile(await textPdf(1)), stub);
    await renderPages(pdfFile(await textPdf(1)), { max: 1 }, stub);
    expect(seen).toHaveLength(2);
    for (const o of seen) expect(o.isEvalSupported).toBe(false);
  });
});
