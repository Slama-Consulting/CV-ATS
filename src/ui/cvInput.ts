// Shared CV-input logic for both tabs (analysis and model CV): reading a dropped
// file, its status line, and choosing between the file and the pasted text.
import { ExtractError, MAX_PAGES, extractFromText } from '../core/extract';
import { t } from '../i18n';
import type { ExtractedDoc, Lang } from '../types';
import type { CvFileState, Msg } from './state';

/** Reads a CV file; never throws (errors become an `error` state). */
export async function loadCvFile(file: File, extract: (f: File) => Promise<ExtractedDoc>): Promise<CvFileState> {
  try {
    return { name: file.name, status: 'ok', doc: await extract(file) };
  } catch (e) {
    if (e instanceof ExtractError) return { name: file.name, status: 'error', error: e.kind, pages: e.pages };
    return { name: file.name, status: 'error', error: 'failed' };
  }
}

export function cvStatus(f: CvFileState | undefined, hasKey: boolean): { text: string; tone: '' | 'ok' | 'err' } {
  if (!f) return { text: '', tone: '' };
  if (f.status === 'reading') return { text: t('ui.cv.reading', { name: f.name }), tone: '' };
  if (f.status === 'error') {
    if (f.error === 'too_long') return { text: t('ui.cv.tooLong', { pages: f.pages ?? '?', max: MAX_PAGES }), tone: 'err' };
    if (f.error === 'unsupported') return { text: t('ui.cv.unsupported'), tone: 'err' };
    return { text: t('ui.cv.failed'), tone: 'err' };
  }
  if (f.doc && !f.doc.hasText) return { text: t(hasKey ? 'ui.cv.scannedKey' : 'ui.cv.scanned'), tone: 'err' };
  return { text: t('ui.cv.loaded', { name: f.name, pages: f.doc?.pages ?? 1 }), tone: 'ok' };
}

/** The readable file wins; otherwise the pasted text; otherwise a field-targeted error. */
export function resolveCvInput(
  f: CvFileState | undefined,
  pasted: string,
  ids: { file: string; text: string },
): { doc: ExtractedDoc } | { error: Msg & { field?: string } } {
  if (f?.status === 'reading') return { error: { key: 'ui.error.cvReading', field: ids.file } };
  if (f?.status === 'ok' && f.doc?.hasText) return { doc: f.doc };
  const text = pasted.trim();
  if (text) {
    const doc = extractFromText(text);
    return doc.hasText ? { doc } : { error: { key: 'ui.error.cvTooShort', field: ids.text } };
  }
  if (f) return { error: { key: 'ui.error.cvUnreadable', field: ids.text } };
  return { error: { key: 'ui.error.noCv', field: ids.text } };
}

/** The text used for cost estimates (readable file, else pasted text). */
export function currentCvText(f: CvFileState | undefined, pasted: string): string {
  if (f?.status === 'ok' && f.doc?.hasText) return f.doc.text;
  return pasted.trim();
}

/** "0,03 €" / "€0.03"; below one cent: "< 0,01 €". */
export function formatEur(eur: number, lang: Lang): string {
  const fmt = new Intl.NumberFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return eur < 0.01 ? `< ${fmt.format(0.01)}` : fmt.format(eur);
}
