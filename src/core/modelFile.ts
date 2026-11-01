// Reads a model CV (PDF or PNG/JPEG/WEBP image) into page images for the vision
// call. The size cap is checked BEFORE any byte is read; image types are taken
// from the file's magic bytes, never from its name or declared type alone.
import { renderPages as renderPdfPages, type PageRenderer } from './extract';

export const MAX_MODEL_BYTES = 10 * 1024 * 1024;
export const MAX_MODEL_MB = 10;
export const MAX_MODEL_PAGES = 2;
/** Long edge of a model image sent to the API (≈ 1 500 image tokens per page). */
export const MODEL_IMAGE_EDGE = 1200;
const DECODE_TIMEOUT_MS = 15000;

export type ModelFileErrorKind = 'too_big' | 'unsupported' | 'failed';

export class ModelFileError extends Error {
  kind: ModelFileErrorKind;
  constructor(kind: ModelFileErrorKind) {
    super(kind);
    this.name = 'ModelFileError';
    this.kind = kind;
  }
}

export interface ModelFileDeps {
  /** PDF → first page images. Default: pdf.js with the canvas renderer. */
  renderPages?: (file: File) => Promise<string[]>;
  /** Image data URL → smaller JPEG data URL. Default: canvas (browser only). */
  downscale?: (dataUrl: string) => Promise<string>;
  renderPage?: PageRenderer;
}

type ImageMedia = 'image/png' | 'image/jpeg' | 'image/webp';

function sniff(b: Uint8Array): ImageMedia | undefined {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return 'image/webp';
  }
  return undefined;
}

function base64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function kindOf(file: File): 'pdf' | 'image' | undefined {
  const name = file.name.toLowerCase();
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || /\.(png|jpe?g|webp)$/.test(name)) return 'image';
  return undefined;
}

/** Browser downscaler: re-encodes to JPEG with the long edge at most MODEL_IMAGE_EDGE. */
export async function browserDownscale(dataUrl: string): Promise<string> {
  // load/error events, not img.decode(): decode() was seen never settling in an
  // embedded browser. A timeout turns any other hang into a clear "failed".
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ModelFileError('failed')), DECODE_TIMEOUT_MS);
    img.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new ModelFileError('failed'));
    };
    img.src = dataUrl;
  });
  const k = Math.min(1, MODEL_IMAGE_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = canvas.getContext('2d');
  if (!g) throw new ModelFileError('failed');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export async function loadModelFile(file: File, deps: ModelFileDeps = {}): Promise<string[]> {
  if (file.size > MAX_MODEL_BYTES) throw new ModelFileError('too_big');
  const kind = kindOf(file);
  if (!kind) throw new ModelFileError('unsupported');
  if (kind === 'pdf') {
    const render =
      deps.renderPages ?? ((f: File) => renderPdfPages(f, { max: MAX_MODEL_PAGES }, { renderPage: deps.renderPage }));
    let images: string[];
    try {
      images = await render(file);
    } catch {
      throw new ModelFileError('failed');
    }
    if (!images.length) throw new ModelFileError('failed');
    return images.slice(0, MAX_MODEL_PAGES);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const media = sniff(bytes);
  if (!media) throw new ModelFileError('unsupported');
  const url = `data:${media};base64,${base64(bytes)}`;
  try {
    return [await (deps.downscale ?? browserDownscale)(url)];
  } catch {
    throw new ModelFileError('failed');
  }
}
