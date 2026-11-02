import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ENGINE_SOURCES, runSource } from '../src/sources';
import { startupLine } from '../src/startupLine';

const here = path.dirname(fileURLToPath(import.meta.url));
const noop = (): void => {};
const request = { titles: ['Android'], sourceIds: ['x'], maxPerSource: 5, zone: 'France' };

describe('source dispatch', () => {
  it('offers Free-Work and Codeur.com only', () => {
    expect(ENGINE_SOURCES).toEqual([
      { id: 'free-work', label: 'Free-Work' },
      { id: 'codeur', label: 'Codeur.com' },
    ]);
  });

  it.each(['apec', 'upwork', 'linkedin', 'indeed', 'freework', 'lehibou', 'comet', 'freelancerepublik', 'codeur.com', 'codeur/../apec', '', 'free-work/../apec'])('refuses %j without running anything', async (id) => {
    await expect(runSource(id, request, noop, new AbortController().signal)).rejects.toThrow('Source non acceptée');
  });

  it('no reader exists for the sites whose terms forbid robots, or that sit behind a challenge (engine/SOURCES.md)', () => {
    const files = fs.readdirSync(path.join(here, '..', 'src', 'sources'));
    expect(files.filter((f) => /apec|freelancerepublik|lehibou|comet|upwork|linkedin/i.test(f))).toEqual([]);
  });

  it('main.ts is wired to the dispatcher and to a dist/ check', () => {
    const main = fs.readFileSync(path.join(here, '..', 'src', 'main.ts'), 'utf8');
    expect(main).toContain("from './sources'");
    expect(main).toContain('npm run build');
  });

  it('the startup line gives the address only, never the session token', () => {
    expect(startupLine('http://127.0.0.1:8787')).toBe(
      "Moteur prêt : http://127.0.0.1:8787/  Ouvrez le site par cette adresse : la page reçoit d'elle-même le jeton de session (il n'est pas affiché). Ctrl+C pour arrêter.",
    );
    const main = fs.readFileSync(path.join(here, '..', 'src', 'main.ts'), 'utf8');
    expect(main).toContain('console.log(startupLine(server.url))');
    // No console call of main.ts may print the token.
    expect(main.split('\n').filter((l) => /console\./.test(l) && /token/i.test(l))).toEqual([]);
  });

  it('package.json pins every version exactly, and tsx (needed by npm start) is a runtime dependency', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8')) as Record<string, Record<string, string>>;
    const lock = JSON.parse(fs.readFileSync(path.join(here, '..', 'package-lock.json'), 'utf8')) as { packages: Record<string, Record<string, unknown>> };
    expect(pkg.scripts!.start).toBe('tsx src/main.ts');
    expect(pkg.dependencies).toEqual({ playwright: '1.64.1', tsx: '4.23.15' });
    expect(pkg.devDependencies).toEqual({ '@types/node': '24.19.2', typescript: '6.0.3', vitest: '5.0.5' });
    // The lock agrees: same ranges at the root, tsx installed with --omit=dev.
    expect(lock.packages['']!.dependencies).toEqual(pkg.dependencies);
    expect(lock.packages['']!.devDependencies).toEqual(pkg.devDependencies);
    expect(lock.packages['node_modules/tsx']!.dev).toBeUndefined();
    expect(lock.packages['node_modules/tsx']!.version).toBe('4.23.15');
  });
});
