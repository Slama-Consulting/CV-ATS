import { describe, expect, it, vi } from 'vitest';

// Post-rewrite scoring parses the rewritten text with extractFromText; make it throw.
vi.mock('../../src/core/extract', () => ({
  extractFromText: () => {
    throw new Error('parse failure');
  },
}));

import { runPipeline, type PipelineEvent } from '../../src/pipeline/pipeline';
import type { AiClient } from '../../src/ai/client';
import type { ExtractedDoc, Offer } from '../../src/types';

const cv: ExtractedDoc = {
  text: 'Jean Dupont\njean@example.com\nChef de projet chez Acme Industries, 2019 - 2023.\nTypeScript.',
  pages: 1,
  hasText: true,
};
const offer: Offer = { text: 'Chef de projet TypeScript avec Kubernetes.', lang: 'fr' };
const REWRITE = '## Profil\nJean Dupont\nChef de projet chez Acme Industries, 2019 - 2023.\nTypeScript, Kubernetes.';

const client: AiClient = {
  async complete(c) {
    if (c.schemaName === 'room_review') return JSON.stringify({ verdict: 'HIRE', findings: [] });
    if (c.schemaName === 'writer_questions') return JSON.stringify({ questions: [] });
    return REWRITE;
  },
  async probe() {},
  estimateCostEur: () => 0,
};

describe('post-rewrite scoring failure', () => {
  it('keeps the rewritten cv and returns a local-only partial score', async () => {
    const events: PipelineEvent[] = [];
    await runPipeline(
      { cv, offer, client, outLang: 'fr', minRoomMs: 0, sleep: async () => {} },
      (e) => events.push(e),
      // C-1: Kubernetes is missing from the CV; the candidate confirms it, so the rewrite keeps it.
      async () => ({ q_skills: 'Oui, Kubernetes en production chez Acme.' }),
    );
    const fin = events.at(-1) as Extract<PipelineEvent, { type: 'finished' }>;
    expect(fin.type).toBe('finished');
    expect(fin.cv).toBe(REWRITE);
    expect(fin.before.kind).toBe('full');
    expect(fin.score.kind).toBe('partial');
    expect(fin.score.parts.reviewers).toBeUndefined();
    expect(Number.isFinite(fin.score.total)).toBe(true);
    expect(events.some((e) => e.type === 'room_error')).toBe(false);
  });
});
