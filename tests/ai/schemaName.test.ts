import { describe, expect, it } from 'vitest';
import type { AiClient, CompleteOpts } from '../../src/ai/client';
import { runRoom } from '../../src/ai/reviewers';
import { askWriterQuestions, rewriteCv } from '../../src/ai/rewriter';
import { analyzeModel, restructureCv, type ModelStyle } from '../../src/ai/modelCv';
import type { ExtractedDoc, Finding, Offer } from '../../src/types';

// Rule: schemaName is set iff the reply is parsed as JSON. Markdown replies
// (rewrite incl. its retry, restructure incl. its retry) must not set it, or
// the real client appends a "reply with JSON" instruction to the system prompt.

const cv: ExtractedDoc = {
  text: 'Jean Dupont\nChef de projet chez Acme Industries.\nÉquipe de 5 personnes.',
  pages: 1,
  hasText: true,
};
const offer: Offer = { text: 'Chef de projet TypeScript.', lang: 'fr' };
const findings: Finding[] = [
  { quote: 'Équipe de 5 personnes', problem: 'Aucun résultat.', flaggedBy: ['PDG'], severity: 4 },
];
const STYLE: ModelStyle = {
  columns: 1,
  palette: ['#1f3a5f', '#8a9bb0', '#e9eef4'],
  fonts: { heading: 'serif', body: 'serif' },
  sectionOrder: ['Expérience'],
  tone: 'sobre',
  maxWords: 400,
};

function recorder(replies: string[]) {
  const calls: CompleteOpts[] = [];
  let i = 0;
  const client: AiClient = {
    async complete(o) {
      calls.push(o);
      return replies[Math.min(i++, replies.length - 1)];
    },
    async probe() {},
    estimateCostEur: () => 0,
  };
  return { client, calls };
}

describe('schemaName is set iff the reply is parsed as JSON', () => {
  it('reviewers (JSON) set schemaName', async () => {
    const { client, calls } = recorder([JSON.stringify({ verdict: 'HIRE', findings: [] })]);
    await runRoom(client, 'managerCeo', cv, offer, 'fr');
    expect(calls).toHaveLength(1);
    expect(calls[0].schemaName).toBeTruthy();
  });

  it('askWriterQuestions (JSON) sets schemaName', async () => {
    const { client, calls } = recorder([JSON.stringify({ questions: [] })]);
    await askWriterQuestions(client, findings, cv, offer, 'fr');
    expect(calls[0].schemaName).toBeTruthy();
  });

  it('analyzeModel (JSON) sets schemaName', async () => {
    const { client, calls } = recorder([
      JSON.stringify({
        columns: 1,
        palette: ['#112233', '#445566', '#778899'],
        fonts: { heading: 'serif', body: 'sans' },
        sectionOrder: ['Profil'],
        tone: 'sobre',
        maxWords: 400,
      }),
    ]);
    await analyzeModel(client, ['data:image/png;base64,iVBORw0KGgo='], 'fr');
    expect(calls[0].schemaName).toBeTruthy();
  });

  it('rewriteCv (Markdown) never sets schemaName, including the retry', async () => {
    const { client, calls } = recorder([
      'Gain de 40 % sur le budget.',
      'Gain de [À COMPLÉTER : pourcentage] sur le budget.',
    ]);
    await rewriteCv(client, cv, offer, findings, {}, 'fr');
    expect(calls).toHaveLength(2);
    for (const c of calls) expect(c.schemaName).toBeUndefined();
  });

  it('restructureCv (Markdown) never sets schemaName, including the retry', async () => {
    const { client, calls } = recorder([
      '# Jean Dupont\n## Expérience\n- Gain de 40 % chez Acme Industries',
      '# Jean Dupont\n## Expérience\n- Chef de projet chez Acme Industries',
    ]);
    await restructureCv(client, cv.text, STYLE, offer, 'fr');
    expect(calls).toHaveLength(2);
    for (const c of calls) expect(c.schemaName).toBeUndefined();
  });
});
