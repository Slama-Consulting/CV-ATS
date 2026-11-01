import type { SourceRunner } from '../server';
import { FREEWORK_SOURCE_ID, runFreeWork } from './freework';

/** Sources the engine can run. Only Free-Work (decision of Walid, R7); APEC and the rest are not implemented. */
export const ENGINE_SOURCES = [{ id: FREEWORK_SOURCE_ID, label: 'Free-Work' }] as const;

export const runSource: SourceRunner = (id, req, emit, signal) => {
  if (id !== FREEWORK_SOURCE_ID) return Promise.reject(new Error(`Source non acceptée : ${id}`));
  return runFreeWork(id, req, emit, signal);
};
