import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ENGINE_SOURCES, runSource } from '../src/sources';

const here = path.dirname(fileURLToPath(import.meta.url));
const noop = (): void => {};
const request = { titles: ['Android'], sourceIds: ['x'], maxPerSource: 5, zone: 'France' };

describe('source dispatch', () => {
  it('offers Free-Work only', () => {
    expect(ENGINE_SOURCES).toEqual([{ id: 'free-work', label: 'Free-Work' }]);
  });

  it.each(['apec', 'upwork', 'linkedin', 'indeed', 'freework', '', 'free-work/../apec'])('refuses %j without running anything', async (id) => {
    await expect(runSource(id, request, noop, new AbortController().signal)).rejects.toThrow('Source non acceptée');
  });

  it('no APEC reader exists in the engine', () => {
    const files = fs.readdirSync(path.join(here, '..', 'src', 'sources'));
    expect(files.filter((f) => /apec/i.test(f))).toEqual([]);
  });

  it('main.ts is wired to the dispatcher and to a dist/ check', () => {
    const main = fs.readFileSync(path.join(here, '..', 'src', 'main.ts'), 'utf8');
    expect(main).toContain("from './sources'");
    expect(main).toContain('npm run build');
  });
});
