import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { EngineEvent, SearchRequest } from '../../src/search/protocol';
import type { Listing } from '../../src/search/types';
import { generateToken, isAllowedRequest, isAllowedSameOrigin } from './auth';

export type SourceRunner = (
  id: string,
  req: SearchRequest,
  emit: (e: EngineEvent) => void,
  signal: AbortSignal,
) => Promise<void>;

export interface EngineSource {
  id: string;
  label: string;
}

export interface StartServerOptions {
  distDir: string;
  port?: number;
  runSource: SourceRunner;
  /** Sources the engine can run. Only these ids are accepted in a search. Default: none. */
  sources?: EngineSource[];
  /** Request-level timeout of a search. Default 10 minutes (only tests lower it). */
  searchTimeoutMs?: number;
  /** A client that does not read for this long is dropped. Default 30 s (only tests lower it). */
  stallTimeoutMs?: number;
  /** Max wait for the previous run's runners to settle before a new search starts. Default 5 s. */
  settleWaitMs?: number;
}

export interface RunningServer {
  url: string;
  /** The address the server is bound to (always 127.0.0.1). */
  address: string;
  token: string;
  close(): Promise<void>;
}

export const DEFAULT_PORT = 8787;
export const MAX_BODY_BYTES = 16 * 1024;
export const SEARCH_TIMEOUT_MS = 10 * 60 * 1000;
export const STALL_TIMEOUT_MS = 30 * 1000;
export const SETTLE_WAIT_MS = 5 * 1000;

const VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: unknown };
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
})();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

// ---------------------------------------------------------------- validation

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Returns the cleaned request, or null when it is invalid. */
function validateSearchRequest(raw: unknown, knownIds: ReadonlySet<string>): SearchRequest | null {
  if (!isRecord(raw)) return null;
  const { titles, sourceIds, maxPerSource, zone } = raw;

  if (!Array.isArray(titles) || titles.length < 1 || titles.length > 10) return null;
  const cleanTitles: string[] = [];
  for (const t of titles) {
    if (typeof t !== 'string') return null;
    const trimmed = t.trim();
    if (trimmed.length < 1 || trimmed.length > 60) return null;
    cleanTitles.push(trimmed);
  }

  if (!Array.isArray(sourceIds) || sourceIds.length < 1 || sourceIds.length > 10) return null;
  const cleanIds: string[] = [];
  for (const id of sourceIds) {
    if (typeof id !== 'string' || !knownIds.has(id)) return null;
    if (!cleanIds.includes(id)) cleanIds.push(id);
  }

  if (typeof maxPerSource !== 'number' || !Number.isInteger(maxPerSource) || maxPerSource < 1 || maxPerSource > 200) {
    return null;
  }
  if (typeof zone !== 'string' || zone.length > 80) return null;

  return { titles: cleanTitles, sourceIds: cleanIds, maxPerSource, zone };
}

const CONTRACTS = new Set(['freelance', 'cdi', 'cdd', 'other', 'unknown']);
const REMOTES = new Set(['full', 'partial', 'none', 'unknown']);
const REASONS = new Set(['blocked', 'timeout', 'changed', 'forbidden']);

function optString(v: unknown, max: number): string | undefined {
  return typeof v === 'string' ? v.slice(0, max) : undefined;
}
function optNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function cleanListing(raw: unknown, sourceId: string): Listing | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || raw.sourceId !== sourceId) return null;
  if (typeof raw.title !== 'string' || typeof raw.description !== 'string') return null;
  if (typeof raw.contract !== 'string' || !CONTRACTS.has(raw.contract)) return null;
  if (typeof raw.remote !== 'string' || !REMOTES.has(raw.remote)) return null;
  if (raw.lang !== 'fr' && raw.lang !== 'en') return null;

  // Built in the declaration order of Listing so the wire format is stable.
  const out: Listing = { id: raw.id.slice(0, 200), sourceId, title: raw.title.slice(0, 200) } as Listing;
  const company = optString(raw.company, 120);
  if (company !== undefined) out.company = company;
  const via = optString(raw.via, 120);
  if (via !== undefined) out.via = via;
  // The page renders this as a link: only plain web URLs (too long => dropped, a cut URL would point elsewhere).
  if (typeof raw.url === 'string' && raw.url.length <= 500 && /^https?:\/\//i.test(raw.url)) out.url = raw.url;
  out.contract = raw.contract as Listing['contract'];
  out.remote = raw.remote as Listing['remote'];
  const days = optNumber(raw.onSiteDaysPerWeek);
  if (days !== undefined) out.onSiteDaysPerWeek = days;
  if (typeof raw.occasional === 'boolean') out.occasional = raw.occasional;
  if (isRecord(raw.rate) && (raw.rate.unit === 'day' || raw.rate.unit === 'year') && typeof raw.rate.currency === 'string') {
    const min = optNumber(raw.rate.min);
    const max = optNumber(raw.rate.max);
    out.rate = {
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      unit: raw.rate.unit,
      currency: raw.rate.currency.slice(0, 10),
    };
  }
  const location = optString(raw.location, 120);
  if (location !== undefined) out.location = location;
  const postedAt = optString(raw.postedAt, 40);
  if (postedAt !== undefined) out.postedAt = postedAt;
  out.description = raw.description.slice(0, 6000);
  out.lang = raw.lang;
  return out;
}

interface SourceState {
  open: boolean;
  terminal: boolean;
  listings: number;
}

/** Rebuilds an event from known fields only; null when it is not acceptable for this source. */
function sanitizeEvent(raw: unknown, sourceId: string, state: SourceState, max: number): EngineEvent | null {
  if (!isRecord(raw)) return null;
  switch (raw.type) {
    case 'source_started':
      return raw.sourceId === sourceId ? { type: 'source_started', sourceId } : null;
    case 'listing': {
      if (state.listings >= max) return null;
      const listing = cleanListing(raw.listing, sourceId);
      if (!listing) return null;
      state.listings++;
      return { type: 'listing', listing };
    }
    case 'source_done':
      if (raw.sourceId !== sourceId || typeof raw.count !== 'number' || !Number.isInteger(raw.count) || raw.count < 0) {
        return null;
      }
      state.terminal = true;
      return { type: 'source_done', sourceId, count: raw.count };
    case 'source_error':
      if (raw.sourceId !== sourceId || typeof raw.reason !== 'string' || !REASONS.has(raw.reason)) return null;
      state.terminal = true;
      return { type: 'source_error', sourceId, reason: raw.reason as 'blocked' | 'timeout' | 'changed' | 'forbidden' };
    default:
      return null; // includes 'done': only the server ends a search
  }
}

// ---------------------------------------------------------------- helpers

/** After <head>, else after the doctype, never before it (a leading tag would force quirks mode). */
function injectMeta(html: string, meta: string): string {
  const head = /<head(?=[\s>])[^>]*>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + meta + html.slice(head.index + head[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  if (doctype) return html.slice(0, doctype[0].length) + meta + html.slice(doctype[0].length);
  return meta + html;
}

function deny(res: http.ServerResponse): void {
  res.writeHead(403, { 'Content-Length': '0', 'Cache-Control': 'no-store' });
  res.end();
}

function plain(res: http.ServerResponse, status: number, headers: http.OutgoingHttpHeaders = {}): void {
  res.writeHead(status, { 'Content-Length': '0', 'Cache-Control': 'no-store', ...headers });
  res.end();
}

function headerValue(v: string | string[] | undefined): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

// ---------------------------------------------------------------- server

export async function startServer(opts: StartServerOptions): Promise<RunningServer> {
  const distReal = fs.realpathSync.native(opts.distDir);
  const token = generateToken();
  const sources = (opts.sources ?? []).map((s) => ({ id: s.id, label: s.label }));
  const knownIds: ReadonlySet<string> = new Set(sources.map((s) => s.id));
  const timeoutMs = opts.searchTimeoutMs ?? SEARCH_TIMEOUT_MS;
  const requestedPort = opts.port ?? DEFAULT_PORT;
  const stallMs = opts.stallTimeoutMs ?? STALL_TIMEOUT_MS;
  const settleMs = opts.settleWaitMs ?? SETTLE_WAIT_MS;
  /** Runner promises that may still be running after their search was cut short. */
  const outstanding = new Set<Promise<unknown>>();

  let boundPort = requestedPort;
  let active: { ctl: AbortController; settled: Promise<void> } | null = null;

  // ---- static files
  async function resolveStatic(rawPath: string): Promise<string | null> {
    if (!rawPath.startsWith('/') || rawPath.includes('\\') || rawPath.includes('\0')) return null;
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawPath);
    } catch {
      return null;
    }
    if (decoded.includes('\0') || decoded.includes('\\') || decoded.includes(':')) return null;
    const segments = decoded.split('/').filter((s) => s !== '');
    // '~<digit>' blocks Windows 8.3 short names (ENV~1 -> .env).
    if (segments.some((s) => s === '.' || s === '..' || s.startsWith('.') || /~\d/.test(s))) return null;
    if (segments.length === 0) segments.push('index.html');
    let real: string;
    try {
      real = await fs.promises.realpath(path.join(distReal, ...segments));
    } catch {
      return null;
    }
    if (real !== distReal && !real.startsWith(distReal + path.sep)) return null;
    if (path.basename(real).startsWith('.')) return null;
    try {
      if (!(await fs.promises.stat(real)).isFile()) return null;
    } catch {
      return null;
    }
    return real;
  }

  async function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, rawPath: string): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405, { Allow: 'GET, HEAD' });
    const file = await resolveStatic(rawPath);
    if (!file) return plain(res, 404);
    const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

    if (path.dirname(file) === distReal && path.basename(file) === 'index.html') {
      const html = await fs.promises.readFile(file, 'utf8');
      const meta = `<meta name="engine-token" content="${token}">`;
      const body = Buffer.from(injectMeta(html, meta), 'utf8');
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }

    const size = (await fs.promises.stat(file)).size;
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size });
    if (req.method === 'HEAD') return void res.end();
    const stream = fs.createReadStream(file);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }

  // ---- /ping
  function handlePing(req: http.IncomingMessage, res: http.ServerResponse): void {
    if (req.method !== 'GET') return plain(res, 405, { Allow: 'GET' });
    const body = JSON.stringify({ engine: true, version: VERSION, sources });
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(body);
  }

  // ---- /search
  function readBody(req: http.IncomingMessage): Promise<string | 'too-large'> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      let over = false;
      req.on('data', (chunk: Buffer) => {
        if (over) return;
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          over = true;
          chunks.length = 0;
          resolve('too-large');
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (!over) resolve(Buffer.concat(chunks).toString('utf8'));
      });
      req.on('error', reject);
    });
  }

  async function handleSearch(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (req.method !== 'POST') return plain(res, 405, { Allow: 'POST' });
    const contentType = (headerValue(req.headers['content-type']) ?? '').split(';')[0]!.trim().toLowerCase();
    if (contentType !== 'application/json') return plain(res, 415);

    const declared = Number(headerValue(req.headers['content-length']) ?? '0');
    if (declared > MAX_BODY_BYTES) {
      req.resume();
      return plain(res, 413, { Connection: 'close' });
    }
    const body = await readBody(req);
    if (body === 'too-large') return plain(res, 413, { Connection: 'close' });

    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      return plain(res, 400);
    }
    const request = validateSearchRequest(parsed, knownIds);
    if (!request) return plain(res, 400);
    if (active) return plain(res, 409);

    const ctl = new AbortController();
    let finish!: () => void;
    const settled = new Promise<void>((r) => (finish = r));
    active = { ctl, settled };

    let finished = false;
    let timedOut = false;
    res.on('close', () => {
      if (!finished) ctl.abort();
    });
    const aborted = new Promise<'aborted'>((r) => ctl.signal.addEventListener('abort', () => r('aborted'), { once: true }));

    // Runners left over from a cut-short search get a bounded chance to finish first.
    if (outstanding.size > 0) {
      let wait: NodeJS.Timeout | undefined;
      await Promise.race([
        Promise.allSettled([...outstanding]),
        new Promise<void>((r) => (wait = setTimeout(r, settleMs))),
        aborted,
      ]);
      clearTimeout(wait);
    }

    // The request timeout runs from the start of the stream, not from the wait above.
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, timeoutMs);
    timer.unref();

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.flushHeaders();
    let stallTimer: NodeJS.Timeout | undefined;
    const send = (e: EngineEvent): void => {
      if (res.destroyed || res.writableEnded) return;
      if (!res.write(`data: ${JSON.stringify(e)}\n\n`) && !stallTimer) {
        // Backpressure: a client that stays stalled is dropped instead of piling up memory.
        stallTimer = setTimeout(() => {
          ctl.abort();
          res.destroy();
        }, stallMs);
        stallTimer.unref();
        res.once('drain', () => {
          clearTimeout(stallTimer);
          stallTimer = undefined;
        });
      }
    };
    const drained = (): Promise<void> =>
      res.writableNeedDrain && !res.destroyed
        ? new Promise<void>((r) => {
            res.once('drain', () => r());
            res.once('close', () => r());
          })
        : Promise.resolve();

    try {
      for (const id of request.sourceIds) {
        if (ctl.signal.aborted) break;
        const state: SourceState = { open: true, terminal: false, listings: 0 };
        const emit = (raw: EngineEvent): void => {
          if (!state.open || finished) return;
          const event = sanitizeEvent(raw, id, state, request.maxPerSource);
          if (event) send(event);
        };
        let threw = false;
        try {
          const run = (async () =>
            opts.runSource(
              id,
              { ...request, titles: [...request.titles], sourceIds: [...request.sourceIds] },
              emit,
              ctl.signal,
            ))();
          const tracked: Promise<unknown> = run.catch(() => {}).finally(() => outstanding.delete(tracked));
          outstanding.add(tracked);
          await Promise.race([run, aborted]);
        } catch {
          threw = true;
        }
        state.open = false;
        if (!state.terminal) {
          if (threw && !ctl.signal.aborted) send({ type: 'source_error', sourceId: id, reason: 'changed' });
          else if (timedOut) send({ type: 'source_error', sourceId: id, reason: 'timeout' });
        }
        await Promise.race([drained(), aborted]);
      }
    } finally {
      finished = true;
      clearTimeout(timer);
      clearTimeout(stallTimer);
      send({ type: 'done' });
      clearTimeout(stallTimer);
      if (!res.destroyed && !res.writableEnded) res.end();
      active = null;
      finish();
    }
  }

  // ---- routing
  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    if (!isAllowedSameOrigin(req.headers, boundPort)) return deny(res);

    const rawPath = (req.url ?? '/').split('?')[0]!.split('#')[0]!;
    const run = (p: Promise<void> | void): void => {
      Promise.resolve(p).catch(() => {
        if (!res.headersSent) plain(res, 500);
        else res.destroy();
      });
    };

    if (rawPath === '/ping' || rawPath === '/search') {
      if (!isAllowedRequest(req.headers, token, boundPort)) return deny(res);
      return rawPath === '/ping' ? run(handlePing(req, res)) : run(handleSearch(req, res));
    }
    run(serveStatic(req, res, rawPath));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        reject(
          new Error(
            `Le port ${requestedPort} est déjà utilisé (une autre copie du moteur tourne peut-être). ` +
              `Fermez-la, ou choisissez un autre port.`,
          ),
        );
      } else {
        reject(err);
      }
    });
    server.listen(requestedPort, '127.0.0.1', () => resolve());
  });
  boundPort = (server.address() as AddressInfo).port;

  let closing: Promise<void> | null = null;
  return {
    url: `http://127.0.0.1:${boundPort}`,
    address: (server.address() as AddressInfo).address,
    token,
    close(): Promise<void> {
      closing ??= (async () => {
        const running = active;
        running?.ctl.abort();
        const closed = new Promise<void>((resolve) => server.close(() => resolve()));
        server.closeAllConnections();
        await closed;
        await running?.settled;
      })();
      return closing;
    },
  };
}
