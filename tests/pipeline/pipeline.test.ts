import { describe, expect, it } from 'vitest';
import { ROOM_ORDER, runPipeline, type PipelineEvent } from '../../src/pipeline/pipeline';
import type { AiClient, CompleteOpts } from '../../src/ai/client';
import { AiError, type ExtractedDoc, type Offer } from '../../src/types';
import { tFor } from '../../src/i18n';

const cv: ExtractedDoc = {
  text: [
    'Jean Dupont',
    'jean.dupont@example.com',
    '',
    'Expérience',
    'Chef de projet chez Acme Industries, 2019 - 2023.',
    'Responsable de l’équipe de cinq personnes sur divers projets internes.',
    'Compétences',
    'TypeScript, gestion de projet.',
  ].join('\n'),
  pages: 1,
  hasText: true,
};
const offer: Offer = {
  text: 'Nous cherchons un chef de projet TypeScript avec Kubernetes et Terraform.',
  lang: 'fr',
};
const QUOTE = 'Responsable de l’équipe de cinq personnes';
const REVIEW = (verdict: string) =>
  JSON.stringify({
    verdict,
    findings: [{ quote: QUOTE, problem: 'Aucun résultat chiffré.', severity: 4 }],
  });

interface Opts {
  failRooms?: Partial<Record<string, Error>>;
  failAll?: AiError;
  verdict?: string;
  questions?: unknown[];
  rewriteFails?: boolean;
  askFails?: boolean;
}

function fake(o: Opts = {}) {
  const calls: CompleteOpts[] = [];
  const client: AiClient = {
    async complete(c) {
      calls.push(c);
      if (c.schemaName === 'room_review') {
        if (o.failAll) throw o.failAll;
        const key = c.system.includes('recruteur pressé')
          ? 'recruiter'
          : c.system.includes('responsable du recrutement')
            ? 'managerCeo'
            : 'colleagueRival';
        const f = o.failRooms?.[key];
        if (f) throw f;
        return REVIEW(o.verdict ?? 'HIRE');
      }
      if (c.schemaName === 'writer_questions') {
        if (o.askFails) throw new AiError('network');
        return JSON.stringify({
          questions: o.questions ?? [{ id: 'q1', question: 'Quel résultat ?' }],
        });
      }
      if (o.rewriteFails) throw new AiError('rate_limit');
      return '## Profil\nJean Dupont\njean.dupont@example.com\nChef de projet chez Acme Industries, 2019 - 2023.\nCompétences : TypeScript, Kubernetes.';
    },
    async probe() {},
    estimateCostEur: () => 0,
  };
  return { client, calls };
}

const settle = () => new Promise<void>((r) => setTimeout(r, 0));

function instantSleep() {
  const asked: number[] = [];
  return { asked, sleep: async (ms: number) => void asked.push(ms) };
}

type Fin = Extract<PipelineEvent, { type: 'finished' }>;
type Done = Extract<PipelineEvent, { type: 'room_done' }>;
type Err = Extract<PipelineEvent, { type: 'room_error' }>;

async function run(client: AiClient | undefined, answers: Record<string, string> = { q1: 'Réduction de 20 % des coûts' }) {
  const events: PipelineEvent[] = [];
  let asked: { id: string; question: string }[] | undefined;
  await runPipeline(
    { cv, offer, client, outLang: 'fr', minRoomMs: 100, sleep: instantSleep().sleep },
    (e) => events.push(e),
    async (q) => {
      asked = q;
      return answers;
    },
  );
  return { events, asked };
}

const shape = (events: PipelineEvent[]) =>
  events
    .filter((e) => e.type !== 'room_progress')
    .map((e) => ('room' in e ? `${e.type}:${e.room}` : e.type));

const pairs = ROOM_ORDER.flatMap((r) => [`room_started:${r}`, `room_done:${r}`]);

describe('runPipeline with a client', () => {
  it('emits events strictly in ROOM_ORDER and ends with finished', async () => {
    const { client } = fake();
    const { events } = await run(client);
    expect(ROOM_ORDER).toEqual(['ats', 'recruiter', 'managerCeo', 'colleagueRival', 'reportScore', 'writer']);
    expect(shape(events)).toEqual([
      ...pairs.slice(0, 11),
      'needs_answers',
      ...pairs.slice(11),
      'finished',
    ]);
  });

  it('never emits a room_started before the previous room_done', async () => {
    const { client } = fake();
    const { events } = await run(client);
    for (const [i, room] of ROOM_ORDER.entries()) {
      if (i === 0) continue;
      const started = events.findIndex((e) => e.type === 'room_started' && e.room === room);
      const prev = events.findIndex((e) => e.type === 'room_done' && e.room === ROOM_ORDER[i - 1]);
      expect(started).toBeGreaterThan(prev);
    }
  });

  it('launches the three AI rooms in parallel at start', async () => {
    const { client, calls } = fake();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const events: PipelineEvent[] = [];
    const p = runPipeline(
      { cv, offer, client, outLang: 'fr', minRoomMs: 10, sleep: () => gate },
      (e) => events.push(e),
      async () => ({}),
    );
    await settle();
    expect(calls.filter((c) => c.schemaName === 'room_review')).toHaveLength(3);
    expect(events.map((e) => e.type)).not.toContain('room_done');
    release();
    await p;
  });

  it('computes full scores and returns the rewritten cv', async () => {
    const { client } = fake();
    // The shared offer is under 40 words, so keywords are capped at 15 before and after.
    // The old check only passed because the verb « cherchons » counted as a missing
    // keyword; pad with posting boilerplate (not keywords) so the cap does not apply.
    const padded: Offer = {
      ...offer,
      text: `${offer.text} ${Array.from({ length: 5 }, () => 'Nous recherchons un candidat pour rejoindre notre équipe et le poste.').join(' ')}`,
    };
    const events: PipelineEvent[] = [];
    await runPipeline(
      { cv, offer: padded, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep },
      (e) => events.push(e),
      // C-1: Kubernetes is not in the CV; the rewrite may only claim it once the candidate confirms it.
      async () => ({ q1: 'Réduction de 20 % des coûts', q_skills: 'Oui, Kubernetes chez Acme Industries.' }),
    );
    const fin = events.at(-1) as Fin;
    expect(fin.type).toBe('finished');
    expect(fin.before.kind).toBe('full');
    expect(fin.score.kind).toBe('full');
    expect(fin.before.parts.reviewers).toBe(40);
    expect(fin.cv).toContain('Kubernetes');
    expect(fin.score.parts.keywords).toBeGreaterThan(fin.before.parts.keywords);
  });

  it('invalid_key on one room: room_error, others continue, score uses the rest', async () => {
    const { client } = fake({ failRooms: { managerCeo: new AiError('invalid_key') } });
    const { events } = await run(client);
    const err = events.find((e) => e.type === 'room_error') as Err;
    expect(err.room).toBe('managerCeo');
    expect(err.error.kind).toBe('invalid_key');
    expect(events.some((e) => e.type === 'room_done' && e.room === 'recruiter')).toBe(true);
    expect(events.some((e) => e.type === 'room_done' && e.room === 'colleagueRival')).toBe(true);
    expect(events.some((e) => e.type === 'room_done' && e.room === 'managerCeo')).toBe(false);
    const fin = events.at(-1) as Fin;
    expect(fin.before.kind).toBe('full');
    expect(fin.before.parts.reviewers).toBe(40);
  });

  it('wraps non-AiError exceptions as bad_response and never rejects', async () => {
    const { client } = fake({ failRooms: { recruiter: new TypeError('boom') } });
    const { events } = await run(client);
    const err = events.find((e) => e.type === 'room_error') as Err;
    expect(err.error).toBeInstanceOf(AiError);
    expect(err.error.kind).toBe('bad_response');
    expect(events.at(-1)?.type).toBe('finished');
  });

  it('all rooms failing gives a partial score without failing the pipeline', async () => {
    const { client } = fake({ failAll: new AiError('no_credit') });
    const { events } = await run(client);
    expect(events.filter((e) => e.type === 'room_error').map((e) => (e as Err).room)).toEqual([
      'recruiter',
      'managerCeo',
      'colleagueRival',
    ]);
    const fin = events.at(-1) as Fin;
    expect(fin.before.kind).toBe('partial');
    expect(fin.score.kind).toBe('partial');
  });

  it('reportScore merges AI findings with local ones flagged ats/keywords', async () => {
    const { client } = fake();
    const { events } = await run(client);
    const rs = events.find((e) => e.type === 'room_done' && e.room === 'reportScore') as Done;
    const flags = rs.result.findings.flatMap((f) => f.flaggedBy);
    expect(flags).toContain('keywords');
    expect(rs.result.findings.some((f) => f.quote === QUOTE)).toBe(true);
    expect(rs.result.findings.length).toBeGreaterThan(1);
  });

  it('needs_answers precedes the rewrite; askUser {} still reaches finished', async () => {
    const { client, calls } = fake();
    const events: PipelineEvent[] = [];
    let rewritesAtAsk = -1;
    await runPipeline(
      { cv, offer, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep },
      (e) => events.push(e),
      async (q) => {
        expect(q[0]).toEqual({ id: 'q1', question: 'Quel résultat ?' });
        // C-1: the offer's missing skills are asked about too.
        expect(q.some((x) => /Kubernetes/.test(x.question))).toBe(true);
        rewritesAtAsk = calls.filter((c) => c.schemaName === undefined && /réécris un CV/.test(c.system)).length;
        return {};
      },
    );
    expect(rewritesAtAsk).toBe(0);
    expect(calls.filter((c) => c.schemaName === undefined && /réécris un CV/.test(c.system)).length).toBeGreaterThan(0);
    const types = events.map((e) => e.type);
    expect(types.indexOf('needs_answers')).toBeLessThan(types.indexOf('finished'));
    expect((events.at(-1) as Fin).cv).not.toBe('');
  });

  it('does not ask the user when there are no questions', async () => {
    const { client } = fake({ questions: [] });
    // An offer fully covered by the CV: no missing keyword to ask about (C-1).
    const covered: Offer = { text: 'Chef de projet TypeScript.', lang: 'fr' };
    const events: PipelineEvent[] = [];
    let asked: unknown;
    await runPipeline(
      { cv, offer: covered, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep },
      (e) => events.push(e),
      async (q) => {
        asked = q;
        return {};
      },
    );
    expect(asked).toBeUndefined();
    expect(events.map((e) => e.type)).not.toContain('needs_answers');
    expect(events.at(-1)?.type).toBe('finished');
  });

  it('rewrite failure: writer room_error then finished with cv empty and score = before', async () => {
    const { client } = fake({ rewriteFails: true });
    const { events } = await run(client);
    expect(events.some((e) => e.type === 'room_error' && e.room === 'writer')).toBe(true);
    const fin = events.at(-1) as Fin;
    expect(fin.cv).toBe('');
    expect(fin.score).toEqual(fin.before);
  });

  it('askWriterQuestions failure takes the same path', async () => {
    const { client } = fake({ askFails: true });
    const { events } = await run(client);
    expect(events.some((e) => e.type === 'room_error' && e.room === 'writer')).toBe(true);
    expect((events.at(-1) as Fin).cv).toBe('');
  });
});

describe('runPipeline without a client', () => {
  it('produces the exact event sequence with needs_key verdicts and partial scores', async () => {
    const { events } = await run(undefined);
    expect(shape(events)).toEqual([...pairs, 'finished']);
    for (const room of ['recruiter', 'managerCeo', 'colleagueRival', 'writer']) {
      const d = events.find((e) => e.type === 'room_done' && e.room === room) as Done;
      expect(d.result.verdict).toBe('needs_key');
      expect(d.result.findings).toEqual([]);
    }
    const fin = events.at(-1) as Fin;
    expect(fin.before.kind).toBe('partial');
    expect(fin.score).toEqual(fin.before);
    expect(fin.cv).toBe('');
  });

  it('honors minRoomMs with an injected clock: no room_done until its sleep resolves', async () => {
    const pending: { ms: number; resolve: () => void }[] = [];
    const sleep = (ms: number) => new Promise<void>((resolve) => pending.push({ ms, resolve }));
    const events: PipelineEvent[] = [];
    const p = runPipeline(
      { cv, offer, outLang: 'fr', minRoomMs: 700, sleep },
      (e) => events.push(e),
      async () => ({}),
    );
    for (let i = 0; i < ROOM_ORDER.length; i++) {
      await settle();
      expect(pending).toHaveLength(i + 1);
      expect(pending[i].ms).toBe(700);
      expect(events.filter((e) => e.type === 'room_done')).toHaveLength(i);
      expect(events.filter((e) => e.type === 'room_started')).toHaveLength(i + 1);
      pending[i].resolve();
    }
    await p;
    expect(events.at(-1)?.type).toBe('finished');
  });
});

describe('ats room progress', () => {
  it('uses display LABELS of missing keywords, not stemmed keys', async () => {
    const { events } = await run(undefined);
    const lines = events
      .filter((e) => e.type === 'room_progress' && e.room === 'ats')
      .map((e) => (e as { line: string }).line);
    expect(lines).toContain('mot-clé manquant : Kubernetes');
    expect(lines.some((l) => /kubernete\b/.test(l))).toBe(false);
  });

  it('localises with uiLang', async () => {
    const events: PipelineEvent[] = [];
    await runPipeline(
      { cv, offer, outLang: 'fr', uiLang: 'en', minRoomMs: 0, sleep: instantSleep().sleep },
      (e) => events.push(e),
      async () => ({}),
    );
    const lines = events.filter((e) => e.type === 'room_progress').map((e) => (e as { line: string }).line);
    expect(lines).toContain('missing keyword: Kubernetes');
  });
});

describe('progress line interpolation', () => {
  const DOLLAR = "gagné 50 $$ & $' bonus";
  const dollarCv: ExtractedDoc = { ...cv, text: `${cv.text}\n${DOLLAR}` };

  function quoting(quote: string) {
    const client: AiClient = {
      async complete(c) {
        if (c.schemaName === 'room_review') {
          return JSON.stringify({ verdict: 'MAYBE', findings: [{ quote, problem: 'pb $& fin', severity: 4 }] });
        }
        if (c.schemaName === 'writer_questions') return JSON.stringify({ questions: [] });
        return '## Profil\nJean Dupont';
      },
      async probe() {},
      estimateCostEur: () => 0,
    };
    return client;
  }

  async function lines(uiLang: 'fr' | 'en') {
    const events: PipelineEvent[] = [];
    await runPipeline(
      { cv: dollarCv, offer, client: quoting(DOLLAR), outLang: 'fr', uiLang, minRoomMs: 0, sleep: instantSleep().sleep },
      (e) => events.push(e),
      async () => ({}),
    );
    return events.filter((e) => e.type === 'room_progress').map((e) => (e as { line: string }).line);
  }

  it("keeps $$, $& and $' literally in quoted lines (no String.replace patterns)", async () => {
    const all = await lines('fr');
    expect(all).toContain(`« ${DOLLAR} » : pb $& fin`);
  });

  it('quotes AI and report lines in the UI language', async () => {
    const all = await lines('en');
    expect(all).toContain(`"${DOLLAR}": pb $& fin`);
    expect(all.some((l) => l.includes('«'))).toBe(false);
  });

  it('tFor fills variables in one pass with literal values', () => {
    expect(tFor('fr', 'pipeline.atsQuoted', { message: '{line} $&', line: "$' x" })).toBe("{line} $& (« $' x »)");
    expect(tFor('en', 'pipeline.missingKeyword', { label: '$$' })).toBe('missing keyword: $$');
  });
});

describe('room ordering with controllable promises', () => {
  type Ctl = { resolve: (v: string) => void; reject: (e: unknown) => void };

  function gated() {
    const gates: Record<string, Ctl> = {};
    const started: Record<string, Promise<void>> = {};
    const marks: Record<string, () => void> = {};
    for (const k of ['recruiter', 'managerCeo', 'colleagueRival']) {
      started[k] = new Promise<void>((r) => (marks[k] = r));
    }
    const client: AiClient = {
      complete(c) {
        if (c.schemaName === 'room_review') {
          const key = c.system.includes('recruteur pressé')
            ? 'recruiter'
            : c.system.includes('responsable du recrutement')
              ? 'managerCeo'
              : 'colleagueRival';
          if (gates[key]) return Promise.resolve(REVIEW('HIRE')); // re-score after the rewrite
          return new Promise<string>((resolve, reject) => {
            gates[key] = { resolve, reject };
            marks[key]();
          });
        }
        if (c.schemaName === 'writer_questions') return Promise.resolve(JSON.stringify({ questions: [] }));
        return Promise.resolve('## Profil\nJean Dupont\nChef de projet chez Acme Industries.');
      },
      async probe() {},
      estimateCostEur: () => 0,
    };
    return { client, gates, started };
  }

  const doneOrErr = (events: PipelineEvent[]) =>
    events
      .filter((e) => e.type === 'room_done' || e.type === 'room_error')
      .map((e) => `${e.type}:${(e as { room: string }).room}`);

  it('a later room finishing first still emits in ROOM_ORDER', async () => {
    const { client, gates, started } = gated();
    const events: PipelineEvent[] = [];
    const p = runPipeline(
      { cv, offer, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep },
      (e) => events.push(e),
      async () => ({}),
    );
    await Promise.all(Object.values(started));
    gates.colleagueRival.resolve(REVIEW('HIRE'));
    await settle();
    expect(doneOrErr(events)).toEqual(['room_done:ats']);
    gates.managerCeo.resolve(REVIEW('MAYBE'));
    await settle();
    expect(doneOrErr(events)).toEqual(['room_done:ats']);
    gates.recruiter.resolve(REVIEW('PASS'));
    await p;
    expect(doneOrErr(events)).toEqual(ROOM_ORDER.map((r) => `room_done:${r}`));
  });

  it('an earlier room erroring after later rooms are done keeps the order', async () => {
    const { client, gates, started } = gated();
    const events: PipelineEvent[] = [];
    const p = runPipeline(
      { cv, offer, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep },
      (e) => events.push(e),
      async () => ({}),
    );
    await Promise.all(Object.values(started));
    gates.colleagueRival.resolve(REVIEW('HIRE'));
    gates.managerCeo.resolve(REVIEW('HIRE'));
    await settle();
    expect(doneOrErr(events)).toEqual(['room_done:ats']);
    gates.recruiter.reject(new AiError('rate_limit'));
    await p;
    expect(doneOrErr(events)).toEqual([
      'room_done:ats',
      'room_error:recruiter',
      'room_done:managerCeo',
      'room_done:colleagueRival',
      'room_done:reportScore',
      'room_done:writer',
    ]);
    expect(events.at(-1)?.type).toBe('finished');
  });
});

describe('robustness', () => {
  it('an emit that throws neither crashes nor hangs the pipeline', async () => {
    const { client } = fake();
    let count = 0;
    await expect(
      runPipeline(
        { cv, offer, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep },
        () => {
          count += 1;
          throw new Error('listener bug');
        },
        async () => ({}),
      ),
    ).resolves.toBeUndefined();
    expect(count).toBeGreaterThan(ROOM_ORDER.length * 2);
  });

  it('askUser rejecting is treated as skip: rewrite runs with no answers', async () => {
    const { client, calls } = fake();
    const events: PipelineEvent[] = [];
    await runPipeline(
      { cv, offer, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep },
      (e) => events.push(e),
      () => Promise.reject(new Error('dialog closed')),
    );
    const fin = events.at(-1) as Fin;
    expect(fin.type).toBe('finished');
    expect(fin.cv).not.toBe('');
    expect(events.some((e) => e.type === 'room_error')).toBe(false);
    const rewrite = calls.find((c) => c.schemaName === undefined && /réécris un CV/.test(c.system));
    expect(String(rewrite?.user)).toContain('<answers>');
    expect(String(rewrite?.user)).not.toContain('Réponse :');
  });
});

describe('C-1: the after score never rewards an invented skill', () => {
  it('a writer that adds Kubernetes without support gets a placeholder and no keyword gain from it', async () => {
    const { client } = fake();
    const padded: Offer = {
      ...offer,
      text: `${offer.text} ${Array.from({ length: 5 }, () => 'Nous recherchons un candidat pour rejoindre notre équipe et le poste.').join(' ')}`,
    };
    const events: PipelineEvent[] = [];
    await runPipeline(
      { cv, offer: padded, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep },
      (e) => events.push(e),
      async () => ({}),
    );
    const fin = events.at(-1) as Fin;
    expect(fin.cv).toContain('[À COMPLÉTER : Kubernetes ?]');
    expect(fin.cv.replace(/\[À COMPLÉTER[^\]]*\]/g, '')).not.toMatch(/kubernetes/i);
    expect(fin.score.parts.keywords).toBeLessThanOrEqual(fin.before.parts.keywords);
  });
});

describe('I-1: a rewrite truncated twice falls back like other writer failures', () => {
  it("writer room_error 'truncated', then finished with cv '' and score = before", async () => {
    const base = fake().client;
    let rewrites = 0;
    const client: AiClient = {
      ...base,
      async complete(c) {
        if (c.schemaName) return base.complete(c);
        rewrites += 1;
        throw new AiError('truncated');
      },
    };
    const { events } = await run(client);
    const err = events.find((e) => e.type === 'room_error' && e.room === 'writer') as Err;
    expect(err.error.kind).toBe('truncated');
    expect(rewrites).toBe(2);
    const fin = events.at(-1) as Fin;
    expect(fin.cv).toBe('');
    expect(fin.score).toEqual(fin.before);
    expect(tFor('fr', `scene.error.${err.error.kind}`)).toMatch(/coupée/);
  });
});

describe('I-2: abort stops the pipeline', () => {
  it('abort during the room calls: no later AI call, no further event, resolves', async () => {
    const ctl = new AbortController();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const calls: CompleteOpts[] = [];
    const client: AiClient = {
      async complete(c) {
        calls.push(c);
        await gate;
        return REVIEW('HIRE');
      },
      async probe() {},
      estimateCostEur: () => 0,
    };
    const events: PipelineEvent[] = [];
    const p = runPipeline(
      { cv, offer, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep, signal: ctl.signal },
      (e) => events.push(e),
      async () => ({}),
    );
    await settle();
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.signal === ctl.signal)).toBe(true);
    const seen = events.length;
    ctl.abort();
    release();
    await p;
    expect(calls).toHaveLength(3);
    expect(events).toHaveLength(seen);
  });

  it('abort while waiting for the answers: the rewrite is never called and the pipeline resolves', async () => {
    const ctl = new AbortController();
    const { client, calls } = fake();
    const events: PipelineEvent[] = [];
    await runPipeline(
      { cv, offer, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep, signal: ctl.signal },
      (e) => events.push(e),
      () => {
        ctl.abort();
        return new Promise<Record<string, string>>(() => {}); // the form is gone: never answered
      },
    );
    expect(calls.filter((c) => c.schemaName === undefined)).toHaveLength(0);
    expect(events.at(-1)?.type).toBe('needs_answers');
  });

  it('an already-aborted signal makes no AI call at all', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const { client, calls } = fake();
    const events: PipelineEvent[] = [];
    await runPipeline(
      { cv, offer, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep, signal: ctl.signal },
      (e) => events.push(e),
      async () => ({}),
    );
    expect(calls).toHaveLength(0);
    expect(events).toHaveLength(0);
  });
});

describe('M-1: the after score counts the pages of the rewritten text', () => {
  async function afterAts(rewrite: string): Promise<number> {
    const base = fake().client;
    const client: AiClient = { ...base, complete: async (c) => (c.schemaName ? base.complete(c) : rewrite) };
    const events: PipelineEvent[] = [];
    await runPipeline(
      { cv, offer, client, outLang: 'fr', minRoomMs: 0, sleep: instantSleep().sleep },
      (e) => events.push(e),
      async () => ({}),
    );
    return (events.at(-1) as Fin).score.parts.ats;
  }

  it('a rewrite of ~4 pages loses the "too long" ATS points that a 1-page rewrite keeps', async () => {
    const head = '## Profil\nJean Dupont\njean.dupont@example.com\nChef de projet chez Acme Industries.\n';
    const line = 'Pilotage de projets transverses et suivi des équipes. ';
    const short = await afterAts(head + line.repeat(25)); // ~1 page: neither too short nor too long
    const long = await afterAts(head + line.repeat(220));
    expect(long).toBeLessThan(short);
  });
});
