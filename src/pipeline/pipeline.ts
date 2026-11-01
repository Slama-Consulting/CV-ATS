import type { AiClient } from '../ai/client';
import { mergeFindings, reviewersScoreOutOf40, runRoom, type ReviewRoom } from '../ai/reviewers';
import { askWriterQuestions, rewriteCv } from '../ai/rewriter';
import { runAtsChecks } from '../core/atsChecks';
import { extractFromText } from '../core/extract';
import { compareKeywords } from '../core/keywords';
import { computeScore, type ScoreResult } from '../core/score';
import { tFor } from '../i18n';
import {
  AiError,
  type ExtractedDoc,
  type Finding,
  type Lang,
  type Offer,
  type RoomId,
  type RoomResult,
} from '../types';

export const ROOM_ORDER: readonly RoomId[] = [
  'ats',
  'recruiter',
  'managerCeo',
  'colleagueRival',
  'reportScore',
  'writer',
];

const AI_ROOMS: readonly ReviewRoom[] = ['recruiter', 'managerCeo', 'colleagueRival'];
const MAX_PROGRESS_FINDINGS = 5;
const KEYWORD_SEVERITY = 3;

export type Question = { id: string; question: string };

export type PipelineEvent =
  | { type: 'room_started'; room: RoomId }
  | { type: 'room_progress'; room: RoomId; line: string }
  | { type: 'room_done'; room: RoomId; result: RoomResult }
  | { type: 'room_error'; room: RoomId; error: AiError }
  | { type: 'needs_answers'; questions: Question[] }
  | { type: 'finished'; score: ScoreResult; before: ScoreResult; cv: string };

export interface PipelineInput {
  cv: ExtractedDoc;
  offer: Offer;
  client?: AiClient;
  outLang: Lang;
  minRoomMs: number;
  /** Language of the progress lines and persona names; defaults to outLang. */
  uiLang?: Lang;
  /** Injectable delay (tests); defaults to a setTimeout-based sleep. */
  sleep?: (ms: number) => Promise<void>;
  /**
   * Cancel / Start over. Once aborted, in-flight requests are cancelled, no new
   * AI call is made, and the pipeline resolves without emitting anything more.
   */
  signal?: AbortSignal;
}

type Settled = { ok: true; result: RoomResult } | { ok: false; error: AiError };

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function toAiError(e: unknown): AiError {
  if (e instanceof AiError) return e;
  return new AiError('bad_response', e instanceof Error ? e.message : String(e));
}

/** A client that forwards `signal` and refuses any call once it is aborted. */
function abortable(client: AiClient, signal: AbortSignal): AiClient {
  return {
    ...client,
    complete(opts) {
      if (signal.aborted) return Promise.reject(new AiError('network', 'aborted'));
      return client.complete({ ...opts, signal });
    },
  };
}

function launchRooms(client: AiClient, cv: ExtractedDoc, offer: Offer, lang: Lang) {
  const out = {} as Record<ReviewRoom, Promise<Settled>>;
  for (const room of AI_ROOMS) {
    out[room] = Promise.resolve()
      .then(() => runRoom(client, room, cv, offer, lang))
      .then(
        (result): Settled => ({ ok: true, result }),
        (e): Settled => ({ ok: false, error: toAiError(e) }),
      );
  }
  return out;
}

interface Local {
  atsScore: number;
  kwScore: number;
  findings: Finding[];
  lines: string[];
}

function localChecks(doc: ExtractedDoc, offer: Offer, uiLang: Lang): Local {
  const ats = runAtsChecks(doc, uiLang);
  const kw = compareKeywords(offer, doc.text);
  const findings: Finding[] = [];
  const lines: string[] = [];
  for (const issue of ats.issues) {
    const message = tFor(uiLang, issue.messageKey);
    findings.push({
      quote: issue.line ?? '',
      problem: message,
      flaggedBy: ['ats'],
      severity: issue.severity,
    });
    lines.push(
      issue.line ? tFor(uiLang, 'pipeline.atsQuoted', { message, line: issue.line }) : message,
    );
  }
  for (const label of kw.missingLabels) {
    const problem = tFor(uiLang, 'pipeline.missingKeyword', { label });
    findings.push({ quote: '', problem, flaggedBy: ['keywords'], severity: KEYWORD_SEVERITY });
    lines.push(problem);
  }
  return { atsScore: ats.scoreOutOf30, kwScore: kw.scoreOutOf30, findings, lines };
}

function findingLine(f: Finding, uiLang: Lang): string {
  return f.quote ? tFor(uiLang, 'pipeline.findingQuoted', { quote: f.quote, problem: f.problem }) : f.problem;
}

function scoreFrom(local: Local, okResults: RoomResult[]): ScoreResult {
  return computeScore(
    local.atsScore,
    local.kwScore,
    okResults.length > 0 ? reviewersScoreOutOf40(okResults) : undefined,
  );
}

function mergeAll(ai: RoomResult[], local: Finding[]): Finding[] {
  // Local findings with a quote can merge with AI findings on the same line; the
  // quote-less ones (keywords, global ATS issues) must never be collapsed together.
  const quoted = local.filter((f) => f.quote !== '');
  const unquoted = local.filter((f) => f.quote === '');
  const pseudo: RoomResult = { room: 'ats', verdict: 'local', findings: quoted };
  const merged = mergeFindings([...ai, pseudo]);
  return [...merged, ...unquoted].sort((a, b) => b.severity - a.severity);
}

export async function runPipeline(
  input: PipelineInput,
  emit: (e: PipelineEvent) => void,
  askUser: (q: Question[]) => Promise<Record<string, string>>,
): Promise<void> {
  const { cv, offer, outLang, minRoomMs, signal } = input;
  const client = input.client && signal ? abortable(input.client, signal) : input.client;
  const uiLang = input.uiLang ?? outLang;
  const sleep = input.sleep ?? defaultSleep;
  const wait = () => (minRoomMs > 0 ? sleep(minRoomMs) : Promise.resolve());
  const aborted = () => signal?.aborted === true;
  // Settles on abort, so a pending wait (the questions form) never keeps the pipeline alive.
  const onAbort = new Promise<'aborted'>((resolve) => {
    if (!signal) return;
    if (signal.aborted) resolve('aborted');
    else signal.addEventListener('abort', () => resolve('aborted'), { once: true });
  });
  const send = (e: PipelineEvent) => {
    if (aborted()) return;
    try {
      emit(e);
    } catch {
      // a faulty listener must not break the pipeline
    }
  };
  const before0 = { score: undefined as ScoreResult | undefined };

  if (aborted()) return;
  try {
    // AI rooms start immediately, in parallel; events are still emitted in order.
    const running = client ? launchRooms(client, cv, offer, uiLang) : undefined;
    const local = localChecks(cv, offer, uiLang);
    const okResults: RoomResult[] = [];

    for (const room of ROOM_ORDER) {
      if (aborted()) return;
      send({ type: 'room_started', room });
      const minWait = wait();

      if (room === 'ats') {
        for (const line of local.lines) send({ type: 'room_progress', room, line });
        await minWait;
        send({
          type: 'room_done',
          room,
          result: { room, verdict: 'local', findings: local.findings },
        });
      } else if (room === 'recruiter' || room === 'managerCeo' || room === 'colleagueRival') {
        if (!running) {
          await minWait;
          send({ type: 'room_done', room, result: { room, verdict: 'needs_key', findings: [] } });
          continue;
        }
        const settled = await running[room];
        if (aborted()) return;
        if (settled.ok) {
          for (const f of settled.result.findings) {
            send({ type: 'room_progress', room, line: findingLine(f, uiLang) });
          }
          await minWait;
          okResults.push(settled.result);
          send({ type: 'room_done', room, result: settled.result });
        } else {
          await minWait;
          send({ type: 'room_error', room, error: settled.error });
        }
      } else if (room === 'reportScore') {
        const merged = mergeAll(okResults, local.findings);
        before0.score = scoreFrom(local, okResults);
        for (const f of merged.slice(0, MAX_PROGRESS_FINDINGS)) {
          send({ type: 'room_progress', room, line: findingLine(f, uiLang) });
        }
        await minWait;
        send({ type: 'room_done', room, result: { room, verdict: 'scored', findings: merged } });
      } else {
        const before = before0.score ?? scoreFrom(local, okResults);
        const merged = mergeAll(okResults, local.findings);
        if (!client) {
          await minWait;
          send({ type: 'room_done', room, result: { room, verdict: 'needs_key', findings: [] } });
          send({ type: 'finished', score: before, before, cv: '' });
          return;
        }
        try {
          const questions = await askWriterQuestions(client, merged, cv, offer, outLang);
          if (aborted()) return;
          let answers: Record<string, string> = {};
          if (questions.length > 0) {
            send({ type: 'needs_answers', questions });
            try {
              const got = await Promise.race([askUser(questions), onAbort]);
              answers = got === 'aborted' ? {} : (got ?? {});
            } catch {
              answers = {};
            }
            if (aborted()) return;
          }
          const rewritten = await rewriteCv(client, cv, offer, merged, answers, outLang, questions);
          if (aborted()) return;
          let after: ScoreResult;
          try {
            after = await scoreRewritten(client, rewritten, offer, uiLang, before);
          } catch {
            // Scoring must never throw away a good rewrite.
            after = localOnlyScore(rewritten, offer, uiLang, before);
          }
          if (aborted()) return;
          await minWait;
          send({ type: 'room_done', room, result: { room, verdict: 'rewritten', findings: [] } });
          send({ type: 'finished', score: after, before, cv: rewritten });
        } catch (e) {
          if (aborted()) return;
          await minWait;
          send({ type: 'room_error', room, error: toAiError(e) });
          send({ type: 'finished', score: before, before, cv: '' });
        }
      }
    }
  } catch (e) {
    if (aborted()) return;
    // Last resort: the pipeline never rejects.
    const error = toAiError(e);
    send({ type: 'room_error', room: 'writer', error });
    const partial = computeScore(0, 0);
    send({ type: 'finished', score: before0.score ?? partial, before: before0.score ?? partial, cv: '' });
  }
}

/** Fallback when re-scoring fails: local checks only (partial), else `before`'s local parts. */
function localOnlyScore(rewritten: string, offer: Offer, uiLang: Lang, before: ScoreResult): ScoreResult {
  try {
    return scoreFrom(localChecks(extractFromText(rewritten), offer, uiLang), []);
  } catch {
    return computeScore(before.parts.ats, before.parts.keywords);
  }
}

/** Same method as `before`: local checks + the same three rooms, re-run on the rewritten text. */
async function scoreRewritten(
  client: AiClient,
  rewritten: string,
  offer: Offer,
  uiLang: Lang,
  before: ScoreResult,
): Promise<ScoreResult> {
  const doc = extractFromText(rewritten);
  const local = localChecks(doc, offer, uiLang);
  if (before.kind === 'partial') return scoreFrom(local, []);
  const running = launchRooms(client, doc, offer, uiLang);
  const settled = await Promise.all(AI_ROOMS.map((r) => running[r]));
  const ok = settled.flatMap((s) => (s.ok ? [s.result] : []));
  return scoreFrom(local, ok);
}
