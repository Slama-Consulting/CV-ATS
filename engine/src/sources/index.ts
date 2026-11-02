import type { SourceRunner } from '../server';
import { CODEUR_SOURCE_ID, runCodeur } from './codeur';
import { FREEWORK_SOURCE_ID, runFreeWork } from './freework';

/**
 * Sources the engine can run: Free-Work (decision of Walid, R7) and Codeur.com (2026-11-02).
 * APEC, FreelanceRepublik (terms forbid robots), LeHibou (Cloudflare challenge), Comet (no
 * public list) and the rest are not implemented: see engine/SOURCES.md.
 */
export const ENGINE_SOURCES = [
  { id: FREEWORK_SOURCE_ID, label: 'Free-Work' },
  { id: CODEUR_SOURCE_ID, label: 'Codeur.com' },
] as const;

export const runSource: SourceRunner = (id, req, emit, signal) => {
  if (id === FREEWORK_SOURCE_ID) return runFreeWork(id, req, emit, signal);
  if (id === CODEUR_SOURCE_ID) return runCodeur(id, req, emit, signal);
  return Promise.reject(new Error(`Source non acceptée : ${id}`));
};
