import { describe, expect, it, vi } from 'vitest';
import { MAX_MODEL_BYTES, ModelFileError, loadModelFile } from '../../src/core/modelFile';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1]);

const file = (bytes: Uint8Array, name: string, type = '') => new File([bytes as BlobPart], name, { type });
const identity = { downscale: async (u: string) => u };

describe('loadModelFile', () => {
  it('rejects a file above 10 MB before reading it', async () => {
    const f = file(PNG, 'model.png', 'image/png');
    Object.defineProperty(f, 'size', { value: MAX_MODEL_BYTES + 1 });
    const read = vi.spyOn(f, 'arrayBuffer');
    const renderPages = vi.fn(async () => ['x']);
    const err = await loadModelFile(f, { ...identity, renderPages }).catch((e) => e);
    expect(MAX_MODEL_BYTES).toBe(10 * 1024 * 1024);
    expect(err).toBeInstanceOf(ModelFileError);
    expect(err.kind).toBe('too_big');
    expect(read).not.toHaveBeenCalled();
    expect(renderPages).not.toHaveBeenCalled();
  });

  it('rejects other formats', async () => {
    for (const [name, type] of [
      ['model.gif', 'image/gif'],
      ['model.docx', ''],
      ['model.svg', 'image/svg+xml'],
      ['model.html', 'text/html'],
    ]) {
      const err = await loadModelFile(file(PNG, name, type), identity).catch((e) => e);
      expect(err, name).toBeInstanceOf(ModelFileError);
      expect(err.kind).toBe('unsupported');
    }
  });

  it('rejects an image whose bytes do not match its extension', async () => {
    const err = await loadModelFile(file(new Uint8Array([60, 115, 99, 114]), 'model.png', 'image/png'), identity).catch((e) => e);
    expect(err.kind).toBe('unsupported');
  });

  it('reads PNG, JPEG and WEBP images to data URLs typed from their bytes', async () => {
    expect(await loadModelFile(file(PNG, 'a.png', 'image/png'), identity)).toEqual([
      `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`,
    ]);
    const [j] = await loadModelFile(file(JPEG, 'a.JPG'), identity);
    expect(j.startsWith('data:image/jpeg;base64,')).toBe(true);
    const [w] = await loadModelFile(file(WEBP, 'a.webp', 'image/webp'), identity);
    expect(w.startsWith('data:image/webp;base64,')).toBe(true);
  });

  it('passes images through the downscaler', async () => {
    const downscale = vi.fn(async () => 'data:image/jpeg;base64,SMALL');
    expect(await loadModelFile(file(PNG, 'a.png', 'image/png'), { downscale })).toEqual(['data:image/jpeg;base64,SMALL']);
  });

  it('renders the first pages of a PDF through the injected renderer', async () => {
    const renderPages = vi.fn(async () => ['data:image/jpeg;base64,P1', 'data:image/jpeg;base64,P2']);
    const f = file(new Uint8Array([37, 80, 68, 70]), 'model.pdf', 'application/pdf');
    expect(await loadModelFile(f, { ...identity, renderPages })).toHaveLength(2);
    expect(renderPages).toHaveBeenCalledWith(f);
  });

  it('reports a PDF that renders no page as failed', async () => {
    const f = file(new Uint8Array([37, 80, 68, 70]), 'model.pdf', 'application/pdf');
    const err = await loadModelFile(f, { ...identity, renderPages: async () => [] }).catch((e) => e);
    expect(err.kind).toBe('failed');
  });
});
