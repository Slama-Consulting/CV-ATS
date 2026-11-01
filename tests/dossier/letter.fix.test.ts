import { describe, expect, it, vi } from 'vitest';
import { extractHeader, letterWordCount, writeLetter } from '../../src/dossier/letter';
import { AiError } from '../../src/types';
import type { AiClient, CompleteOpts } from '../../src/ai/client';
import type { Listing } from '../../src/search/types';

const LISTING: Listing = {
  id: 'l1',
  sourceId: 's',
  title: 'Développeur Android',
  contract: 'freelance',
  remote: 'full',
  description: 'Mission Android Kotlin.',
  lang: 'fr',
};
const GIVEN = { why: 'Le produit me parle.', firstMove: 'Auditer le build.' };
const words = (n: number) => Array.from({ length: n }, () => 'mot').join(' ');
const body = (n: number, extra = '') =>
  ['Madame, Monsieur,', words(Math.floor(n / 3)) + extra, words(Math.floor(n / 3)), words(n - 2 * Math.floor(n / 3)), 'Cordialement,'].join('\n\n');

function fakeClient(replies: (string | Error)[]) {
  let i = 0;
  const complete = vi.fn(async (_o: CompleteOpts) => {
    const r = replies[Math.min(i++, replies.length - 1)];
    if (r instanceof Error) throw r;
    return r;
  });
  const client: AiClient = { complete, probe: async () => {}, estimateCostEur: () => 0 };
  return { client, complete };
}

describe('hostile header (I-1)', () => {
  const ZW = '\u200b';
  const BIDI = '\u202e';
  const CV = [
    '# Paris 75001',
    '- Paris France',
    '**x** France',
    `a${ZW}b${BIDI}@c.fr`,
    '> Lyon 69001',
    'Paris `75001` France',
    '[Paris] France',
    `Rue${ZW} Lyon 69001`,
  ].join('\n');

  it('drops markdown-shaped location/email segments and strips invisible characters', () => {
    const h = extractHeader(CV);
    expect(h.email).toBe('ab@c.fr');
    expect(h.location).toBe('Rue Lyon 69001');
    expect(h.name).toBeUndefined();
    expect(JSON.stringify(h)).not.toMatch(/[\u200b\u202e#*`>\[\]]/);
  });

  it('the letter header holds none of those characters and the word count excludes it', async () => {
    const { client } = fakeClient([body(377)]);
    const out = await writeLetter(client, CV, LISTING, GIVEN, 'fr');
    const head = out.slice(0, out.indexOf('Madame, Monsieur,'));
    expect(head).toBe('Rue Lyon 69001  \nab@c.fr  \n\n');
    expect(head).not.toMatch(/[\u200b\u202e#*`>\[\]\-]/);
    expect(letterWordCount(out)).toBe(380);
  });

  it('a hostile location alone leaves no header', async () => {
    const { client } = fakeClient([body(377)]);
    const out = await writeLetter(client, '# Paris 75001\n- Paris France\n**x** France', LISTING, GIVEN, 'fr');
    expect(out.startsWith('Madame, Monsieur,')).toBe(true);
  });
});

describe('name stop-words (M-3)', () => {
  it('"Paris France" and "Kotlin Compose" are not names', async () => {
    expect(extractHeader('Paris France').name).toBeUndefined();
    expect(extractHeader('Kotlin Compose').name).toBeUndefined();
    expect(extractHeader('Curriculum Vitae').name).toBeUndefined();
    const { client } = fakeClient([body(377)]);
    const out = await writeLetter(client, 'Kotlin Compose\nAndroid', LISTING, GIVEN, 'fr');
    expect(out.endsWith('Cordialement,')).toBe(true);
    expect(extractHeader('Walid Slama').name).toBe('Walid Slama');
  });
});

describe('request budget (M-1)', () => {
  it('a truncated reply followed by a good one uses 2 requests', async () => {
    const { client, complete } = fakeClient([new AiError('truncated'), body(377)]);
    const out = await writeLetter(client, 'x', LISTING, GIVEN, 'fr');
    expect(complete).toHaveBeenCalledTimes(2);
    expect(out).toContain('Cordialement,');
  });

  it('the ceiling is 3 HTTP requests: truncation retry + length request leave no room for another', async () => {
    const { client, complete } = fakeClient([new AiError('truncated'), body(700), new AiError('truncated'), body(377)]);
    const out = await writeLetter(client, 'x', LISTING, GIVEN, 'fr');
    expect(complete).toHaveBeenCalledTimes(3);
    expect(letterWordCount(out)).toBe(703); // the good reply is kept
  });

  it('a first reply truncated twice on the last allowed request fails with truncated', async () => {
    const { client, complete } = fakeClient([new AiError('truncated')]);
    await expect(writeLetter(client, 'x', LISTING, GIVEN, 'fr')).rejects.toMatchObject({ kind: 'truncated' });
    expect(complete).toHaveBeenCalledTimes(2);
  });
});

describe('placeholders position (M-2)', () => {
  it('with a 5-paragraph model body both go right before the closing line', async () => {
    const five = ['Madame, Monsieur,', 'p1 ' + words(90), 'p2 ' + words(90), 'p3 ' + words(90), 'p4 ' + words(90), 'p5 ' + words(10), 'Cordialement,'].join('\n\n');
    const { client } = fakeClient([five]);
    const out = await writeLetter(client, 'x', LISTING, {}, 'fr');
    expect(out.endsWith('p5 ' + words(10) + '\n\n[À COMPLÉTER : pourquoi cette mission]\n\n[À COMPLÉTER : mon premier geste]\n\nCordialement,')).toBe(true);
  });
});

describe('opener variants (M-5)', () => {
  const run = async (head: string) => {
    const bad = `Madame, Monsieur,\n\n${head} ${words(370)}\n\nCordialement,`;
    const { client, complete } = fakeClient([bad, body(377)]);
    await writeLetter(client, 'x', LISTING, GIVEN, 'fr');
    return complete;
  };
  it('curly apostrophe', async () => {
    const c = await run('Je me permets d’écrire.');
    expect(c).toHaveBeenCalledTimes(2);
    expect((c.mock.calls[1][0] as CompleteOpts).user).toContain("« Je me permets d' »");
  });
  it('leading ** markers', async () => {
    expect(await run('**Je me permets de** vous écrire.')).toHaveBeenCalledTimes(2);
  });
  it('variant "je me permet de"', async () => {
    const c = await run('Je me permet de vous écrire.');
    expect(c).toHaveBeenCalledTimes(2);
    expect((c.mock.calls[1][0] as CompleteOpts).user).toContain('« Je me permet de »');
  });
});

describe('plans, not past experience', () => {
  it('the prompt says so in French and English', async () => {
    const fr = fakeClient([body(377)]);
    await writeLetter(fr.client, 'x', LISTING, GIVEN, 'fr');
    expect(fr.complete.mock.calls[0][0].system).toContain("des projets et des motivations du candidat, PAS de l'expérience passée");
    const en = fakeClient([body(377)]);
    await writeLetter(en.client, 'x', { ...LISTING, lang: 'en' }, GIVEN, 'en');
    expect(en.complete.mock.calls[0][0].system).toContain("plans and motivation, NOT past experience");
  });
});
