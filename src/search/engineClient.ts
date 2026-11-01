import type { EngineEvent, SearchRequest } from './protocol';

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

/** Shape check against the EngineEvent union. The engine already sanitises; this is the second wall. */
function isEngineEvent(v: unknown): v is EngineEvent {
  if (!isRecord(v)) return false;
  switch (v.type) {
    case 'source_started':
      return typeof v.sourceId === 'string';
    case 'source_done':
      return typeof v.sourceId === 'string' && typeof v.count === 'number' && Number.isFinite(v.count);
    case 'source_error':
      return typeof v.sourceId === 'string' && REASONS.has(v.reason);
    case 'listing': {
      const l = v.listing;
      return (
        isRecord(l) &&
        typeof l.id === 'string' &&
        typeof l.title === 'string' &&
        typeof l.sourceId === 'string' &&
        optionalStrings(l, ['company', 'via', 'url', 'location', 'postedAt', 'description', 'contract', 'remote', 'lang'])
      );
    }
    case 'done':
      return true;
    default:
      return false;
  }
}

// ------------------------------------------------------------------ search

/**
 * Runs a search on the engine and calls `onEvent` for each valid event, in order.
 *
 * - Aborting `signal` ends the call by RESOLVING (never rejecting), cancels the stream and
 *   stops all further `onEvent` calls. Closing the fetch is what makes the engine stop.
 * - The stream ending without a `done` event also resolves, and no event is invented: the
 *   caller decides what an incomplete run means.
 * - Rejects with an `EngineClientError` (see kinds) on a missing token, a failed request,
 *   a non-200 status (code only, never the body) or a broken stream.
 */
export async function runEngineSearch(
  req: SearchRequest,
  onEvent: (e: EngineEvent) => void,
  signal: AbortSignal,
  fetchFn: typeof fetch = globalThis.fetch.bind(globalThis),
  doc?: Document,
): Promise<void> {
  const token = readToken(doc);
  if (token === undefined) throw new EngineClientError('engine_token_missing');
  if (signal.aborted) return;

  let res: Response;
  try {
    res = await fetchFn('/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Engine-Token': token },
      body: JSON.stringify(req),
      cache: 'no-store',
      credentials: 'omit',
      signal,
    });
  } catch (e) {
    if (isAbort(e, signal)) return;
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
  let pending = '';
  let dataLines: string[] = [];
  let stopped = false;

  const dispatch = (): void => {
    if (dataLines.length === 0) return;
    const payload = dataLines.join('\n');
    dataLines = [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return; // not JSON: ignored, the stream goes on
    }
    if (isEngineEvent(parsed) && !signal.aborted) onEvent(parsed);
  };

  const handleLine = (line: string): void => {
    if (line === '') return dispatch();
    if (line.startsWith(':')) return; // comment / keep-alive
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    if (field !== 'data') return; // event:, id:, retry: carry nothing for us
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    dataLines.push(value);
  };

  /** Consumes complete lines (LF, CRLF or CR). A trailing CR waits: its LF may come next. */
  const drain = (final: boolean): void => {
    let start = 0;
    for (let i = 0; i < pending.length; i++) {
      const c = pending.charCodeAt(i);
      if (c !== 10 && c !== 13) continue;
      if (c === 13) {
        if (i === pending.length - 1 && !final) break;
        const end = i;
        if (pending.charCodeAt(i + 1) === 10) i++;
        handleLine(pending.slice(start, end));
      } else {
        handleLine(pending.slice(start, i));
      }
      start = i + 1;
      if (signal.aborted) break;
    }
    pending = pending.slice(start);
    if (final) {
      if (pending !== '') handleLine(pending);
      pending = '';
      dispatch(); // a last event without its blank line
    }
  };

  const onAbort = (): void => {
    stopped = true;
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener('abort', onAbort, { once: true });

  try {
    for (;;) {
      if (signal.aborted) return;
      const { done, value } = await reader.read();
      if (signal.aborted) return;
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      drain(false);
      if (pending.length > MAX_PENDING_CHARS) {
        void reader.cancel().catch(() => {});
        throw new EngineClientError('engine_stream');
      }
    }
    pending += decoder.decode();
    drain(true);
  } catch (e) {
    if (e instanceof EngineClientError) throw e;
    if (stopped || isAbort(e, signal)) return;
    throw new EngineClientError('engine_stream');
  } finally {
    signal.removeEventListener('abort', onAbort);
    if (signal.aborted) void reader.cancel().catch(() => {});
    try {
      reader.releaseLock();
    } catch {
      /* a read may still be pending after an abort: nothing to release */
    }
  }
}
