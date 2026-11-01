import type { EngineEvent, SearchRequest } from './protocol';
import type { Listing } from './types';

/**
 * Client of the local search engine (engine/), which serves this very site on
 * http://127.0.0.1:<port>/ and injects <meta name="engine-token"> into index.html.
 *
 * - The token goes in the X-Engine-Token header only: never in a URL, never logged.
 * - Errors are typed codes (no user-visible text here; wording lives in the UI layer).
 * - Everything read from the engine is untrusted data: shapes are checked, strings stay strings.
 */

export type EngineClientErrorKind =
  /** The page carries no (usable) engine token: not served by the engine. */
  | 'engine_token_missing'
  /** The request could not be made (engine stopped, network error). */
  | 'engine_unreachable'
  /** The engine answered with a status other than 200; see `status`. */
  | 'engine_http'
  /** A 200 that is not an event stream. */
  | 'engine_bad_response'
  /** The stream broke, or sent an unbounded amount of data without a line end. */
  | 'engine_stream';

export class EngineClientError extends Error {
  readonly kind: EngineClientErrorKind;
  /** Set for `engine_http` only. */
  readonly status?: number;

  constructor(kind: EngineClientErrorKind, status?: number) {
    // The message is the code itself: no response body, no token, no detail.
    super(kind);
    this.name = 'EngineClientError';
    this.kind = kind;
    if (status !== undefined) this.status = status;
  }
}

export interface EngineInfo {
  sources: { id: string; label: string }[];
}

const MAX_PING_CHARS = 64 * 1024;
const MAX_SOURCES = 20;
const MAX_ID_CHARS = 60;
const MAX_LABEL_CHARS = 80;
/** Largest unterminated line / pending event the client will hold (the engine caps a listing far below). */
const MAX_PENDING_CHARS = 8 * 1024 * 1024;
/** The engine generates 48 hex characters; anything outside this alphabet is not a token. */
const TOKEN_RE = /^[A-Za-z0-9._~-]{1,200}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function pageDocument(doc?: Document): Document | undefined {
  return doc ?? (typeof document === 'undefined' ? undefined : document);
}

/** The token injected by the engine, or undefined (hosted static site, empty or header-unsafe value). */
function readToken(doc?: Document): string | undefined {
  const content = pageDocument(doc)?.querySelector('meta[name="engine-token"]')?.getAttribute('content');
  return typeof content === 'string' && TOKEN_RE.test(content) ? content : undefined;
}

function isAbort(e: unknown, signal?: AbortSignal): boolean {
  return signal?.aborted === true || (typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError');
}

// ------------------------------------------------------------------ detection

/**
 * Asks the engine who it is. `undefined` means "no engine here" (hosted static site, engine
 * stopped, anything unexpected). On a page without the engine token no request is made at
 * all: the engine requires the token even for /ping.
 */
export async function detectEngine(
  fetchFn: typeof fetch = globalThis.fetch.bind(globalThis),
  signal?: AbortSignal,
  doc?: Document,
): Promise<EngineInfo | undefined> {
  const token = readToken(doc);
  if (token === undefined) return undefined;
  try {
    const res = await fetchFn('/ping', {
      method: 'GET',
      headers: { 'X-Engine-Token': token },
      cache: 'no-store',
      credentials: 'omit',
      ...(signal ? { signal } : {}),
    });
    if (res.status !== 200) return undefined;
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (type !== 'application/json') return undefined;
    const text = await res.text();
    if (text.length > MAX_PING_CHARS) return undefined;
    const data: unknown = JSON.parse(text);
    if (!isRecord(data) || data.engine !== true || !Array.isArray(data.sources)) return undefined;

    const sources: EngineInfo['sources'] = [];
    for (const s of data.sources) {
      if (sources.length >= MAX_SOURCES) break;
      if (!isRecord(s) || typeof s.id !== 'string' || typeof s.label !== 'string') continue;
      const id = s.id.slice(0, MAX_ID_CHARS);
      if (id === '' || sources.some((x) => x.id === id)) continue;
      sources.push({ id, label: s.label.slice(0, MAX_LABEL_CHARS) });
    }
    return { sources };
  } catch {
    return undefined;
  }
}

// ------------------------------------------------------------------ events

const REASONS: ReadonlySet<unknown> = new Set(['blocked', 'timeout', 'changed', 'forbidden']);

function optionalStrings(o: Record<string, unknown>, keys: string[]): boolean {
  return keys.every((k) => o[k] === undefined || typeof o[k] === 'string');
}

const CONTRACTS: ReadonlySet<unknown> = new Set(['freelance', 'cdi', 'cdd', 'other', 'unknown']);
const REMOTES: ReadonlySet<unknown> = new Set(['full', 'partial', 'none', 'unknown']);

/**
 * Shape check against the EngineEvent union, returning the event (undefined when invalid). The engine
 * already sanitises; this is the second wall. A listing with an out-of-range enum is not lost: contract
 * and remote fall back to 'unknown', lang to 'fr'.
 */
function parseEngineEvent(v: unknown): EngineEvent | undefined {
  if (!isRecord(v)) return undefined;
  switch (v.type) {
    case 'source_started':
      return typeof v.sourceId === 'string' ? (v as EngineEvent) : undefined;
    case 'source_done':
      return typeof v.sourceId === 'string' && typeof v.count === 'number' && Number.isFinite(v.count) ? (v as EngineEvent) : undefined;
    case 'source_error':
      return typeof v.sourceId === 'string' && REASONS.has(v.reason) ? (v as EngineEvent) : undefined;
    case 'listing': {
      const l = v.listing;
      if (
        !isRecord(l) ||
        typeof l.id !== 'string' ||
        typeof l.title !== 'string' ||
        typeof l.sourceId !== 'string' ||
        !optionalStrings(l, ['company', 'via', 'url', 'location', 'postedAt', 'description'])
      ) {
        return undefined;
      }
      const listing = {
        ...l,
        contract: CONTRACTS.has(l.contract) ? l.contract : 'unknown',
        remote: REMOTES.has(l.remote) ? l.remote : 'unknown',
        lang: l.lang === 'fr' || l.lang === 'en' ? l.lang : 'fr',
      };
      return { type: 'listing', listing: listing as unknown as Listing };
    }
    case 'done':
      return { type: 'done' };
    default:
      return undefined;
  }
}

// ------------------------------------------------------------------ search

/**
 * Runs a search on the engine and calls `onEvent` for each valid event, in order.
 *
 * Resolves with how the run ended:
 * - 'done'    a `done` event was delivered (the engine finished the search);
 * - 'aborted' `signal` was aborted (never a rejection): the stream is cancelled and no further
 *             `onEvent` call is made. Closing the fetch is what makes the engine stop;
 * - 'ended'   the stream closed without a `done` event (engine died, connection cut). No event
 *             is invented: the caller decides what an incomplete run means.
 * Rejects with an `EngineClientError` (see kinds) on a missing token, a failed request, a
 * non-200 status (code only, never the body) or a broken stream. If `onEvent` throws, that
 * exception propagates unchanged and the stream is cancelled (the engine stops searching).
 */
export type RunOutcome = 'done' | 'aborted' | 'ended';

export async function runEngineSearch(
  req: SearchRequest,
  onEvent: (e: EngineEvent) => void,
  signal: AbortSignal,
  fetchFn: typeof fetch = globalThis.fetch.bind(globalThis),
  doc?: Document,
): Promise<RunOutcome> {
  const token = readToken(doc);
  if (token === undefined) throw new EngineClientError('engine_token_missing');
  if (signal.aborted) return 'aborted';

  let res: Response;
  try {
    res = await fetchFn('/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', 'X-Engine-Token': token },
      body: JSON.stringify(req),
      cache: 'no-store',
      credentials: 'omit',
      signal,
    });
  } catch (e) {
    if (isAbort(e, signal)) return 'aborted';
    throw new EngineClientError('engine_unreachable');
  }

  if (res.status !== 200) {
    void res.body?.cancel().catch(() => {});
    throw new EngineClientError('engine_http', res.status);
  }
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type !== 'text/event-stream' || !res.body) {
    void res.body?.cancel().catch(() => {});
    throw new EngineClientError('engine_bad_response');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8'); // streaming: a character split between chunks decodes correctly
  /**
   * The unterminated tail, kept as pieces: text that holds no line end is only pushed here, never
   * concatenated or rescanned, so a huge line arriving in small chunks costs linear time.
   */
  let tail: string[] = [];
  let tailChars = 0;
  let tailHoldsCr = false; // the tail ends with a CR whose LF may still come
  let dataLines: string[] = [];
  let dataChars = 0;
  let stopped = false;
  let sawDone = false;
  let consumerFailure: { error: unknown } | undefined;

  const dispatch = (): void => {
    if (dataLines.length === 0) return;
    const payload = dataLines.join('\n');
    dataLines = [];
    dataChars = 0;
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return; // not JSON: ignored, the stream goes on
    }
    const event = parseEngineEvent(parsed);
    if (!event || signal.aborted) return;
    if (event.type === 'done') sawDone = true;
    try {
      onEvent(event);
    } catch (error) {
      consumerFailure = { error };
      throw error;
    }
  };

  const handleLine = (line: string): void => {
    if (line === '') return dispatch();
    if (line.startsWith(':')) return; // comment / keep-alive
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    if (field !== 'data') return; // event:, id:, retry: carry nothing for us
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    dataChars += value.length + 1;
    if (dataChars > MAX_PENDING_CHARS) throw new EngineClientError('engine_stream');
    dataLines.push(value);
  };

  /** Consumes complete lines (LF, CRLF or CR). A trailing CR waits: its LF may come next. */
  const drain = (pending: string, final: boolean): void => {
    let start = 0;
    let heldCr = -1;
    for (let i = 0; i < pending.length; i++) {
      const c = pending.charCodeAt(i);
      if (c !== 10 && c !== 13) continue;
      if (c === 13) {
        if (i === pending.length - 1 && !final) {
          heldCr = i;
          break;
        }
        const end = i;
        if (pending.charCodeAt(i + 1) === 10) i++;
        handleLine(pending.slice(start, end));
      } else {
        handleLine(pending.slice(start, i));
      }
      start = i + 1;
      if (signal.aborted) break;
    }
    const rest = start > 0 ? pending.slice(start) : pending;
    if (final) {
      if (rest !== '') handleLine(rest);
      dispatch(); // a last event without its blank line
      return;
    }
    tail = rest === '' ? [] : [rest];
    tailChars = rest.length;
    tailHoldsCr = heldCr >= 0;
  };

  /** Adds decoded text. Only text with a line end (or following a held CR) is joined and scanned. */
  const feed = (text: string, final: boolean): void => {
    if (!final && !tailHoldsCr && !/[\r\n]/.test(text)) {
      if (text !== '') {
        tail.push(text);
        tailChars += text.length;
      }
    } else {
      const joined = tail.join('') + text;
      tail = [];
      tailChars = 0;
      tailHoldsCr = false;
      drain(joined, final);
    }
    if (tailChars > MAX_PENDING_CHARS) throw new EngineClientError('engine_stream');
  };

  const onAbort = (): void => {
    stopped = true;
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener('abort', onAbort, { once: true });

  let clean = false;
  try {
    for (;;) {
      if (signal.aborted) return 'aborted';
      const { done, value } = await reader.read();
      if (signal.aborted) return 'aborted';
      if (done) break;
      feed(decoder.decode(value, { stream: true }), false);
    }
    feed(decoder.decode(), true);
    if (signal.aborted) return 'aborted';
    clean = true;
    return sawDone ? 'done' : 'ended';
  } catch (e) {
    if (consumerFailure) throw consumerFailure.error; // the caller's own exception, unchanged
    if (e instanceof EngineClientError) throw e;
    if (stopped || isAbort(e, signal)) return 'aborted';
    throw new EngineClientError('engine_stream');
  } finally {
    signal.removeEventListener('abort', onAbort);
    // Any exit other than a clean end of stream closes the connection, so the engine stops searching.
    if (!clean || signal.aborted) void reader.cancel().catch(() => {});
    try {
      reader.releaseLock();
    } catch {
      /* a read may still be pending after an abort: nothing to release */
    }
  }
}
