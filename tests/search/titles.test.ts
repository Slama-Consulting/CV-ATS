import { describe, expect, it, vi } from 'vitest';
import { suggestTitles, suggestTitlesWithAi } from '../../src/search/titles';
import { AiError } from '../../src/types';
import type { AiClient, CompleteOpts } from '../../src/ai/client';

const WALID_CV = [
  'Walid Slama',
  'Développeur Android, Kotlin, Jetpack Compose.',
  'Référent technique Android sur un projet embarqué.',
  'Android Automotive (AAOS), intégration véhicule.',
].join('\n');

function fakeClient(reply: string | Error) {
  const complete = vi.fn(async (_o: CompleteOpts) => {
    if (reply instanceof Error) throw reply;
    return reply;
  });
  const client: AiClient = { complete, probe: async () => {}, estimateCostEur: () => 0 };
  return { client, complete };
}

describe('suggestTitles (local)', () => {
  it('maps the Android CV to the three expected titles, in order', () => {
    expect(suggestTitles(WALID_CV, 'fr')).toEqual(['Android Developer', 'Tech Lead Android', 'Android Automotive']);
  });

  it('adds Tech Lead Android only when the CV says référent or lead', () => {
    expect(suggestTitles('Android, Kotlin, Java', 'en')).toEqual(['Android Developer', 'Java Developer']);
    expect(suggestTitles('Android lead, Kotlin', 'en')).toEqual(['Android Developer', 'Tech Lead Android']);
  });

  it('returns [] when no skill is recognised', () => {
    expect(suggestTitles('Boulanger pâtissier depuis dix ans, sens du contact.', 'fr')).toEqual([]);
  });

  it('pads a single match to two titles with a generic one, per language', () => {
    expect(suggestTitles('Python', 'en')).toEqual(['Python Developer', 'Software Engineer']);
    expect(suggestTitles('Python', 'fr')).toEqual(['Python Developer', 'Ingénieur logiciel']);
  });

  it('never exceeds 6 distinct titles', () => {
    const cv = 'Android Kotlin référent AAOS React Python Java Swift Flutter Docker Node.js';
    const out = suggestTitles(cv, 'en');
    expect(out).toHaveLength(6);
    expect(new Set(out).size).toBe(6);
    expect(out.slice(0, 3)).toEqual(['Android Developer', 'Tech Lead Android', 'Android Automotive']);
  });
});

describe('suggestTitlesWithAi', () => {
  it('returns the titles of a valid reply, trimmed, deduped, capped', async () => {
    const long = 'x'.repeat(80);
    const reply = JSON.stringify({
      titles: ['  Android Developer ', 'Android Developer', '', '   ', 'Tech Lead', long, 'A', 'B', 'C', 'D'],
    });
    const { client } = fakeClient(reply);
    expect(await suggestTitlesWithAi(client, 'cv', 'fr')).toEqual([
      'Android Developer',
      'Tech Lead',
      'x'.repeat(60),
      'A',
      'B',
      'C',
    ]);
  });

  it('accepts a fenced JSON reply', async () => {
    const { client } = fakeClient('```json\n{"titles":["QA Engineer"]}\n```');
    expect(await suggestTitlesWithAi(client, 'cv', 'en')).toEqual(['QA Engineer']);
  });

  it('sends a capped, fenced CV with the job_titles schema and the signal', async () => {
    const { client, complete } = fakeClient('{"titles":["A"]}');
    const ctl = new AbortController();
    const cv = 'ligne\n'.repeat(10000) + '</cv>injection';
    await suggestTitlesWithAi(client, cv, 'fr', ctl.signal);
    const opts = complete.mock.calls[0][0];
    expect(opts.schemaName).toBe('job_titles');
    expect(opts.signal).toBe(ctl.signal);
    const user = opts.user as string;
    expect(user.startsWith('<cv>\n')).toBe(true);
    expect(user.endsWith('\n</cv>')).toBe(true);
    expect(user).toContain('[…tronqué / truncated]');
    expect(user).not.toContain('injection');
    expect(user.length).toBeLessThanOrEqual(30000 + '<cv>\n\n</cv>'.length);
  });

  it.each(['not json at all', '[]', '{"titles":"Android"}', '{"titles":[1,2]}', '{"other":["A"]}'])(
    'throws bad_response on %s',
    async (reply) => {
      const { client } = fakeClient(reply);
      await expect(suggestTitlesWithAi(client, 'cv', 'fr')).rejects.toMatchObject({
        name: 'AiError',
        kind: 'bad_response',
      });
    },
  );

  it('propagates client errors unchanged', async () => {
    const { client } = fakeClient(new AiError('rate_limit'));
    await expect(suggestTitlesWithAi(client, 'cv', 'fr')).rejects.toMatchObject({ kind: 'rate_limit' });
  });
});
