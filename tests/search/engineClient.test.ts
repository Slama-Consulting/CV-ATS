// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { detectEngine, EngineClientError, runEngineSearch } from '../../src/search/engineClient';
import type { EngineEvent, SearchRequest } from '../../src/search/protocol';

const TOKEN = 'abc123def456';
const enc = new TextEncoder();

function pageWith(token: string | null): Document {
  const meta = token === null ? '' : `<meta name="engine-token" content="${token}">`;
  const doc = document.implementation.createHTMLDocument('t');
  doc.head.innerHTML = meta;
  return doc;
}

const REQ: SearchRequest = { titles: ['dev'], sourceIds: ['a'], maxPerSource: 10, zone: 'Paris' };

function listing(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'l1',
    sourceId: 'a',
    title: 'Dev',
    contract: 'freelance',
    remote: 'full',
    description: 'd',
    lang: 'fr',
    ...over,
  };
}
const ev = (e: unknown): string => `data: ${JSON.stringify(e)}\n\n`;

function streamOf(chunks: (string | Uint8Array)[], opts: { error?: Error } = {}): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) {
        const c = chunks[i++]!;
        controller.enqueue(typeof c === 'string' ? enc.encode(c) : c);
      } else if (opts.error) {
        controller.error(opts.error);
      } else {
        controller.close();
      }
    },
  });
}

function sseResponse(body: ReadableStream<Uint8Array> | string | null, init: ResponseInit = {}): Response {
  const headers = { 'Content-Type': 'text/event-stream; charset=utf-8', ...(init.headers as Record<string, string> | undefined) };
  return new Response(body, { status: 200, ...init, headers });
}

function fetchReturning(res: Response | (() => Response)) {
  return vi.fn(async (_u: RequestInfo | URL, _i?: RequestInit) => (typeof res === 'function' ? res() : res)) as unknown as typeof fetch & {
    mock: { calls: [RequestInfo | URL, RequestInit | undefined][] };
  };
}

async function collect(chunks: (string | Uint8Array)[], extra?: Parameters<typeof streamOf>[1]): Promise<EngineEvent[]> {
  const out: EngineEvent[] = [];
  await runEngineSearch(
    REQ,
    (e) => out.push(e),
    new AbortController().signal,
    fetchReturning(sseResponse(streamOf(chunks, extra))),
    pageWith(TOKEN),
  );
  return out;
}

const jsonRes = (body: unknown, init: ResponseInit = {}): Response =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    ...init,
  });

describe('detectEngine', () => {
  const doc = pageWith(TOKEN);

  it('returns the sources of a real engine and sends the token in the header only', async () => {
    const f = fetchReturning(() => jsonRes({ engine: true, version: '1', sources: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }));
    const r = await detectEngine(f, undefined, doc);
    expect(r).toEqual({ sources: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/ping');
    expect((init!.headers as Record<string, string>)['X-Engine-Token']).toBe(TOKEN);
    expect(String(url)).not.toContain(TOKEN);
  });

  it('forwards the abort signal to fetch', async () => {
    const f = fetchReturning(() => jsonRes({ engine: true, sources: [] }));
    const ctl = new AbortController();
    await detectEngine(f, ctl.signal, doc);
    expect(f.mock.calls[0]![1]!.signal).toBe(ctl.signal);
  });

  it('is undefined when fetch rejects', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('network');
    }) as unknown as typeof fetch;
    expect(await detectEngine(f, undefined, doc)).toBeUndefined();
  });

  it('is undefined on 404, 403 and any non-200', async () => {
    for (const status of [404, 403, 500, 204]) {
      const f = fetchReturning(() => jsonRes({ engine: true, sources: [] }, { status }));
      expect(await detectEngine(f, undefined, doc), String(status)).toBeUndefined();
    }
  });

  it('is undefined for an HTML answer (static host fallback), even with status 200', async () => {
    const f = fetchReturning(() => new Response('<!doctype html><title>x</title>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    expect(await detectEngine(f, undefined, doc)).toBeUndefined();
  });

  it('is undefined for a JSON body served with the wrong content type', async () => {
    const f = fetchReturning(() => new Response(JSON.stringify({ engine: true, sources: [] }), { status: 200, headers: { 'Content-Type': 'text/plain' } }));
    expect(await detectEngine(f, undefined, doc)).toBeUndefined();
  });

  it('is undefined for invalid JSON', async () => {
    const f = fetchReturning(() => jsonRes('{not json'));
    expect(await detectEngine(f, undefined, doc)).toBeUndefined();
  });

  it('is undefined unless engine === true (exactly)', async () => {
    for (const engine of [false, 'true', 1, undefined, null]) {
      const f = fetchReturning(() => jsonRes({ engine, sources: [] }));
      expect(await detectEngine(f, undefined, doc), String(engine)).toBeUndefined();
    }
    expect(await detectEngine(fetchReturning(() => jsonRes([])), undefined, doc)).toBeUndefined();
    expect(await detectEngine(fetchReturning(() => jsonRes('null')), undefined, doc)).toBeUndefined();
  });

  it('is undefined when sources is not an array', async () => {
    for (const sources of [undefined, 'x', { id: 'a' }, null]) {
      const f = fetchReturning(() => jsonRes({ engine: true, sources }));
      expect(await detectEngine(f, undefined, doc)).toBeUndefined();
    }
  });

  it('drops malformed source entries, duplicates and empty ids', async () => {
    const f = fetchReturning(() =>
      jsonRes({
        engine: true,
        sources: [{ id: 'a', label: 'A' }, null, 'x', { id: 1, label: 'n' }, { id: 'b' }, { id: '', label: 'e' }, { id: 'a', label: 'dup' }, { id: 'c', label: 'C' }],
      }),
    );
    expect(await detectEngine(f, undefined, doc)).toEqual({ sources: [{ id: 'a', label: 'A' }, { id: 'c', label: 'C' }] });
  });

  it('caps the number of sources at 20 and the strings', async () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ id: `s${i}`, label: `L${i}` }));
    const r = await detectEngine(fetchReturning(() => jsonRes({ engine: true, sources: many })), undefined, doc);
    expect(r!.sources).toHaveLength(20);
    expect(r!.sources[19]!.id).toBe('s19');

    const long = await detectEngine(
      fetchReturning(() => jsonRes({ engine: true, sources: [{ id: 'i'.repeat(500), label: 'l'.repeat(500) }] })),
      undefined,
      doc,
    );
    expect(long!.sources[0]!.id).toHaveLength(60);
    expect(long!.sources[0]!.label).toHaveLength(80);
  });

  it('keeps a label that contains markup as plain data', async () => {
    const label = '<img src=x onerror=alert(1)>';
    const r = await detectEngine(fetchReturning(() => jsonRes({ engine: true, sources: [{ id: 'a', label }] })), undefined, doc);
    expect(r!.sources[0]!.label).toBe(label);
  });

  it('does not even call fetch when the page carries no token (hosted site)', async () => {
    const f = fetchReturning(() => jsonRes({ engine: true, sources: [] }));
    expect(await detectEngine(f, undefined, pageWith(null))).toBeUndefined();
    expect(f).not.toHaveBeenCalled();
  });

  it('is undefined when the body is absurdly large', async () => {
    const f = fetchReturning(() => jsonRes(JSON.stringify({ engine: true, sources: [], pad: 'x'.repeat(200_000) })));
    expect(await detectEngine(f, undefined, doc)).toBeUndefined();
  });
});

describe('runEngineSearch: request', () => {
  it('POSTs /search with the token in the header and the JSON body, never in the URL', async () => {
    const f = fetchReturning(() => sseResponse(streamOf([ev({ type: 'done' })])));
    await runEngineSearch(REQ, () => {}, new AbortController().signal, f, pageWith(TOKEN));
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/search');
    expect(String(url)).not.toContain(TOKEN);
    expect(init!.method).toBe('POST');
    expect(init!.headers).toEqual({ 'Content-Type': 'application/json', Accept: 'text/event-stream', 'X-Engine-Token': TOKEN });
    expect(JSON.parse(init!.body as string)).toEqual(REQ);
    expect(JSON.stringify(init!.body)).not.toContain(TOKEN);
  });

  it('rejects with engine_token_missing, without calling fetch, when the page has no token', async () => {
    const f = fetchReturning(() => sseResponse(streamOf([])));
    const p = runEngineSearch(REQ, () => {}, new AbortController().signal, f, pageWith(null));
    await expect(p).rejects.toBeInstanceOf(EngineClientError);
    await expect(p).rejects.toMatchObject({ kind: 'engine_token_missing' });
    expect(f).not.toHaveBeenCalled();
  });

  it('treats an empty or header-unsafe token as missing', async () => {
    for (const t of ['', '   ', 'a b', 'tok\nen', 'x'.repeat(500)]) {
      const f = fetchReturning(() => sseResponse(streamOf([])));
      await expect(runEngineSearch(REQ, () => {}, new AbortController().signal, f, pageWith(t)), JSON.stringify(t)).rejects.toMatchObject({
        kind: 'engine_token_missing',
      });
      expect(f).not.toHaveBeenCalled();
    }
  });

  it('rejects with the status only on a non-200, never echoing the body', async () => {
    for (const status of [400, 403, 409, 413, 500]) {
      const f = fetchReturning(() => new Response('SECRET-BODY-TEXT', { status }));
      const err = await runEngineSearch(REQ, () => {}, new AbortController().signal, f, pageWith(TOKEN)).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(EngineClientError);
      expect((err as EngineClientError).kind).toBe('engine_http');
      expect((err as EngineClientError).status).toBe(status);
      expect(String((err as Error).message)).not.toContain('SECRET');
      expect(JSON.stringify(err)).not.toContain('SECRET');
      expect(String((err as Error).message)).not.toContain(TOKEN);
    }
  });

  it('rejects with engine_unreachable when fetch fails (not an abort)', async () => {
    const f = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(runEngineSearch(REQ, () => {}, new AbortController().signal, f, pageWith(TOKEN))).rejects.toMatchObject({ kind: 'engine_unreachable' });
  });

  it('rejects with engine_bad_response when a 200 is not an event stream', async () => {
    const f = fetchReturning(() => new Response('<html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } }));
    await expect(runEngineSearch(REQ, () => {}, new AbortController().signal, f, pageWith(TOKEN))).rejects.toMatchObject({ kind: 'engine_bad_response' });
  });
});

describe('runEngineSearch: stream parsing', () => {
  const a: EngineEvent = { type: 'source_started', sourceId: 'a' };
  const l: EngineEvent = { type: 'listing', listing: listing() as never };
  const d: EngineEvent = { type: 'source_done', sourceId: 'a', count: 1 };
  const end: EngineEvent = { type: 'done' };

  it('delivers one event per data line, in order', async () => {
    expect(await collect([ev(a), ev(l), ev(d), ev(end)])).toEqual([a, l, d, end]);
  });

  it('handles several events in one chunk', async () => {
    expect(await collect([ev(a) + ev(l) + ev(d) + ev(end)])).toEqual([a, l, d, end]);
  });

  it('reassembles an event cut anywhere across chunks (byte-by-byte)', async () => {
    const all = enc.encode(ev(a) + ev(l) + ev(d) + ev(end));
    const chunks = Array.from(all, (b) => new Uint8Array([b]));
    expect(await collect(chunks)).toEqual([a, l, d, end]);
  });

  it('reassembles an event cut in the middle of the JSON and of the blank line', async () => {
    const s = ev(l);
    expect(await collect([s.slice(0, 10), s.slice(10, s.length - 1), s.slice(s.length - 1), ev(end)])).toEqual([l, end]);
  });

  it('decodes a multi-byte UTF-8 character split between two chunks (euro sign, accented letter)', async () => {
    const e1: EngineEvent = { type: 'listing', listing: listing({ title: 'Dév à 500€/j', description: 'é€' }) as never };
    const bytes = enc.encode(ev(e1));
    for (const needle of ['€', 'é', 'à']) {
      const at = enc.encode(ev(e1).slice(0, ev(e1).indexOf(needle))).length + 1; // inside the character
      expect(await collect([bytes.slice(0, at), bytes.slice(at)]), needle).toEqual([e1]);
    }
    const out = await collect([bytes.slice(0, enc.encode(ev(e1).slice(0, ev(e1).indexOf('€'))).length + 1), bytes.slice(enc.encode(ev(e1).slice(0, ev(e1).indexOf('€'))).length + 1)]);
    expect((out[0] as { listing: { title: string } }).listing.title).toBe('Dév à 500€/j');
  });

  it('accepts CRLF line endings, a lone CR, and a CRLF split between chunks', async () => {
    const crlf = (e: unknown) => `data: ${JSON.stringify(e)}\r\n\r\n`;
    expect(await collect([crlf(a) + crlf(end)])).toEqual([a, end]);
    expect(await collect([`data: ${JSON.stringify(a)}\r\r`, `data: ${JSON.stringify(end)}\r\r`])).toEqual([a, end]);
    const s = crlf(a);
    expect(await collect([s.slice(0, s.length - 3), s.slice(s.length - 3, s.length - 2), s.slice(s.length - 2), crlf(end)])).toEqual([a, end]);
  });

  it('ignores comments and keep-alives', async () => {
    expect(await collect([': keep-alive\n\n', ev(a), ':ping\r\n\r\n', ': another\n', ev(end)])).toEqual([a, end]);
  });

  it('accepts "data:" without the optional space', async () => {
    expect(await collect([`data:${JSON.stringify(a)}\n\n`])).toEqual([a]);
  });

  it('delivers a final event that has no trailing blank line', async () => {
    expect(await collect([ev(a), `data: ${JSON.stringify(end)}`])).toEqual([a, end]);
    expect(await collect([ev(a), `data: ${JSON.stringify(end)}\n`])).toEqual([a, end]);
  });

  it('ignores non-JSON data lines without aborting the stream', async () => {
    expect(await collect([ev(a), 'data: not json at all\n\n', 'data: {"type":\n\n', 'data:\n\n', ev(end)])).toEqual([a, end]);
  });

  it('ignores other SSE fields (event:, id:, retry:)', async () => {
    expect(await collect([`event: message\nid: 7\nretry: 100\ndata: ${JSON.stringify(a)}\n\n`, ev(end)])).toEqual([a, end]);
  });

  it('drops events that fail the shape check and keeps going', async () => {
    const bad: unknown[] = [
      null,
      42,
      'x',
      [],
      {},
      { type: 'unknown' },
      { type: 'source_started' },
      { type: 'source_started', sourceId: 5 },
      { type: 'source_done', sourceId: 'a' },
      { type: 'source_done', sourceId: 'a', count: '1' },
      { type: 'source_done', sourceId: 'a', count: Number.NaN },
      { type: 'source_error', sourceId: 'a' },
      { type: 'source_error', sourceId: 'a', reason: 'weird' },
      { type: 'source_error', sourceId: 'a', reason: 5 },
      { type: 'listing' },
      { type: 'listing', listing: null },
      { type: 'listing', listing: 'x' },
      { type: 'listing', listing: listing({ id: 5 }) },
      { type: 'listing', listing: listing({ title: undefined }) },
      { type: 'listing', listing: listing({ sourceId: {} }) },
      { type: 'listing', listing: listing({ company: 5 }) },
      { type: 'listing', listing: listing({ description: 5 }) },
      { type: 'listing', listing: listing({ url: ['x'] }) },
    ];
    const chunks = [ev(a), ...bad.map((b) => ev(b)), ev({ type: 'source_error', sourceId: 'a', reason: 'blocked' }), ev(end)];
    expect(await collect(chunks)).toEqual([a, { type: 'source_error', sourceId: 'a', reason: 'blocked' }, end]);
  });

  it('keeps a listing whose text contains markup as plain data', async () => {
    const title = '<script>alert(1)</script><img src=x onerror=alert(2)>';
    const e: EngineEvent = { type: 'listing', listing: listing({ title, description: '<b>x</b>' }) as never };
    const out = await collect([ev(e)]);
    expect(out).toEqual([e]);
    expect((out[0] as { listing: { title: string } }).listing.title).toBe(title);
  });

  it('survives a 1 MB data line', async () => {
    const big: EngineEvent = { type: 'listing', listing: listing({ description: 'x'.repeat(1_000_000) }) as never };
    const out = await collect([ev(big), ev(end)]);
    expect(out).toHaveLength(2);
    expect((out[0] as { listing: { description: string } }).listing.description).toHaveLength(1_000_000);
  });

  it('survives a 1 MB line that is not JSON, and a flood of tiny chunks', async () => {
    expect(await collect([`data: ${'z'.repeat(1_000_000)}\n\n`, ev(end)])).toEqual([end]);
  });

  it('rejects with engine_stream rather than buffering without bound', async () => {
    const f = fetchReturning(() => sseResponse(streamOf(['data: ' + 'z'.repeat(9_000_000)])));
    await expect(runEngineSearch(REQ, () => {}, new AbortController().signal, f, pageWith(TOKEN))).rejects.toMatchObject({ kind: 'engine_stream' });
  });

  it('resolves, without inventing any event, when the stream ends without done', async () => {
    const seen = await collect([ev(a), ev(l)]);
    expect(seen).toEqual([a, l]);
  });

  it('rejects with engine_stream when the connection breaks mid-stream (events before it are delivered)', async () => {
    const seen: EngineEvent[] = [];
    const f = fetchReturning(() => sseResponse(streamOf([ev(a)], { error: new TypeError('network error') })));
    await expect(runEngineSearch(REQ, (e) => seen.push(e), new AbortController().signal, f, pageWith(TOKEN))).rejects.toMatchObject({ kind: 'engine_stream' });
    expect(seen).toEqual([a]);
  });
});

describe('runEngineSearch: abort', () => {
  it('resolves quietly when aborted mid-stream, stops delivering, and cancels the stream', async () => {
    const ctl = new AbortController();
    const seen: EngineEvent[] = [];
    let cancelled = false;
    let n = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        n++;
        c.enqueue(enc.encode(ev({ type: 'source_started', sourceId: `s${n}` })));
      },
      cancel() {
        cancelled = true;
      },
    });
    const f = fetchReturning(() => sseResponse(body));
    const outcome = await runEngineSearch(
      REQ,
      (e) => {
        seen.push(e);
        if (seen.length === 3) ctl.abort();
      },
      ctl.signal,
      f,
      pageWith(TOKEN),
    );
    expect(outcome).toBe('aborted');
    expect(seen).toHaveLength(3);
    expect(cancelled).toBe(true);
    const after = n;
    await new Promise((r) => setTimeout(r, 20));
    expect(n).toBe(after); // nothing keeps pulling
  });

  it('stops delivering the rest of a chunk once aborted, and keeps no reading going when the stream ignores cancel()', async () => {
    const ctl = new AbortController();
    const seen: EngineEvent[] = [];
    let pulls = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        pulls++;
        c.enqueue(enc.encode(ev({ type: 'source_started', sourceId: 'a' }) + ev({ type: 'source_started', sourceId: 'b' }) + ev({ type: 'source_started', sourceId: 'c' })));
      },
      cancel() {
        /* a misbehaving source: keeps enqueuing */
      },
    });
    expect(await runEngineSearch(REQ, (e) => (seen.push(e), ctl.abort()), ctl.signal, fetchReturning(() => sseResponse(body)), pageWith(TOKEN))).toBe('aborted');
    expect(seen).toEqual([{ type: 'source_started', sourceId: 'a' }]);
    expect(pulls).toBeLessThanOrEqual(2);
  });

  it('resolves, without calling fetch, when the signal is already aborted', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const f = fetchReturning(() => sseResponse(streamOf([])));
    expect(await runEngineSearch(REQ, () => {}, ctl.signal, f, pageWith(TOKEN))).toBe('aborted');
    expect(f).not.toHaveBeenCalled();
  });

  it('resolves when fetch itself rejects with an AbortError after the abort', async () => {
    const ctl = new AbortController();
    const f = vi.fn(
      (_u: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init!.signal!.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
        }),
    ) as unknown as typeof fetch;
    const p = runEngineSearch(REQ, () => {}, ctl.signal, f, pageWith(TOKEN));
    ctl.abort();
    await expect(p).resolves.toBe('aborted');
  });

  it('resolves when the stream errors with an AbortError after the abort, and never calls onEvent afterwards', async () => {
    const ctl = new AbortController();
    const seen: EngineEvent[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const body = new ReadableStream<Uint8Array>({
      async pull(c) {
        await gate;
        c.enqueue(enc.encode(ev({ type: 'source_started', sourceId: 'late' })));
        c.error(new DOMException('aborted', 'AbortError'));
      },
    });
    const p = runEngineSearch(REQ, (e) => seen.push(e), ctl.signal, fetchReturning(() => sseResponse(body)), pageWith(TOKEN));
    await new Promise((r) => setTimeout(r, 5));
    ctl.abort();
    release();
    await expect(p).resolves.toBe('aborted');
    expect(seen).toEqual([]);
  });

  it('does not leave an unhandled rejection after an abort', async () => {
    const unhandled: unknown[] = [];
    const h = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', h);
    try {
      const ctl = new AbortController();
      const body = new ReadableStream<Uint8Array>({
        pull(c) {
          c.enqueue(enc.encode(ev({ type: 'source_started', sourceId: 'x' })));
        },
      });
      await runEngineSearch(REQ, () => ctl.abort(), ctl.signal, fetchReturning(() => sseResponse(body)), pageWith(TOKEN));
      await new Promise((r) => setTimeout(r, 30));
    } finally {
      process.off('unhandledRejection', h);
    }
    expect(unhandled).toEqual([]);
  });
});

describe('runEngineSearch: outcome', () => {
  const run = (chunks: string[]) =>
    runEngineSearch(REQ, () => {}, new AbortController().signal, fetchReturning(sseResponse(streamOf(chunks))), pageWith(TOKEN));

  it("is 'done' when a done event was delivered", async () => {
    expect(await run([ev({ type: 'source_started', sourceId: 'a' }), ev({ type: 'done' })])).toBe('done');
    expect(await run([`data: ${JSON.stringify({ type: 'done' })}`])).toBe('done'); // final event, no blank line
  });

  it("is 'ended' when the stream closes without done (nothing invented)", async () => {
    const seen: EngineEvent[] = [];
    const out = await runEngineSearch(
      REQ,
      (e) => seen.push(e),
      new AbortController().signal,
      fetchReturning(sseResponse(streamOf([ev({ type: 'source_started', sourceId: 'a' })]))),
      pageWith(TOKEN),
    );
    expect(out).toBe('ended');
    expect(seen).toEqual([{ type: 'source_started', sourceId: 'a' }]);
    expect(await run([])).toBe('ended');
    expect(await run([ev({ type: 'source_done', sourceId: 'a', count: 0 })])).toBe('ended');
  });

  it("an invalid 'done'-like event does not count as done", async () => {
    expect(await run([ev({ type: 'done_' }), 'data: {"type":"done"\n\n'])).toBe('ended');
  });

  it("is 'aborted' before streaming and while streaming", async () => {
    const pre = new AbortController();
    pre.abort();
    expect(await runEngineSearch(REQ, () => {}, pre.signal, fetchReturning(sseResponse(streamOf([]))), pageWith(TOKEN))).toBe('aborted');

    const ctl = new AbortController();
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(enc.encode(ev({ type: 'source_started', sourceId: 'x' })));
      },
    });
    expect(await runEngineSearch(REQ, () => ctl.abort(), ctl.signal, fetchReturning(sseResponse(body)), pageWith(TOKEN))).toBe('aborted');
  });
});

describe('runEngineSearch: listing enums', () => {
  it("normalises unknown contract/remote to 'unknown' and lang to 'fr' without losing the listing", async () => {
    const out = await collect([
      ev({ type: 'listing', listing: listing({ contract: 'weird', remote: 5, lang: 'de' }) }),
      ev({ type: 'listing', listing: listing({ id: 'l2', contract: undefined, remote: undefined, lang: undefined }) }),
      ev({ type: 'listing', listing: listing({ id: 'l3', contract: 'cdd', remote: 'partial', lang: 'en' }) }),
    ]);
    const pick = (e: EngineEvent) => {
      const l = (e as { listing: { id: string; contract: string; remote: string; lang: string } }).listing;
      return [l.id, l.contract, l.remote, l.lang];
    };
    expect(out.map(pick)).toEqual([
      ['l1', 'unknown', 'unknown', 'fr'],
      ['l2', 'unknown', 'unknown', 'fr'],
      ['l3', 'cdd', 'partial', 'en'],
    ]);
  });
});

describe('runEngineSearch: cost and limits', () => {
  /**
   * Work counter (K4): the characters the parser joins (tail pieces, data lines). A parser that
   * re-joins the whole tail at every chunk joins O(n^2 / chunk) characters; a linear one about n.
   */
  async function collectCountingJoins(chunks: Uint8Array[]): Promise<{ out: EngineEvent[]; joined: number; ms: number }> {
    const spy = vi.spyOn(Array.prototype, 'join');
    const t = performance.now();
    try {
      const out = await collect(chunks);
      const joined = spy.mock.results.reduce((n, r) => n + (typeof r.value === 'string' ? r.value.length : 0), 0);
      return { out, joined, ms: performance.now() - t };
    } finally {
      spy.mockRestore();
    }
  }
  /** Backstop only: the count above is the assertion that matters. */
  const BACKSTOP_MS = 10_000;

  it('reads a 2 MB data line sent in 16 KB chunks: the line is joined about once', async () => {
    const line = enc.encode(`data: ${'y'.repeat(2_000_000)}

`);
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < line.length; i += 16 * 1024) chunks.push(line.slice(i, i + 16 * 1024));
    const { out, joined, ms } = await collectCountingJoins([...chunks, enc.encode(`data: ${JSON.stringify({ type: 'done' })}

`)]);
    expect(chunks.length).toBe(123);
    expect(out).toEqual([{ type: 'done' }]);
    // the tail once (all but the last chunk), the data line once (as the payload), a few short strings
    expect(joined).toBeGreaterThan(2 * 2_000_000 - 16 * 1024);
    expect(joined).toBeLessThan(2 * 2_000_000 + 10_000);
    expect(ms).toBeLessThan(BACKSTOP_MS);
  });

  it('stays linear on a 7 MB line sent in 1 KB chunks (a rescan per chunk would join billions of characters)', async () => {
    const line = enc.encode(`data: ${'y'.repeat(7_000_000)}

`);
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < line.length; i += 1024) chunks.push(line.slice(i, i + 1024));
    const { out, joined, ms } = await collectCountingJoins([...chunks, enc.encode(`data: ${JSON.stringify({ type: 'done' })}

`)]);
    expect(chunks.length).toBe(6836);
    expect(out).toEqual([{ type: 'done' }]);
    expect(joined).toBeGreaterThan(2 * 7_000_000 - 1024);
    expect(joined).toBeLessThan(2 * 7_000_000 + 10_000);
    expect(ms).toBeLessThan(BACKSTOP_MS);
  }, 20_000);

  it('keeps a CR held at a chunk end working with the scan offset', async () => {
    const a = JSON.stringify({ type: 'source_started', sourceId: 'a' });
    expect(await collect([`data: ${a}\r`, '\n\r', '\ndata: {"type":"done"}\r', '\r'])).toEqual([{ type: 'source_started', sourceId: 'a' }, { type: 'done' }]);
  });

  it('rejects with engine_stream when the data lines of one event add up past the cap, and cancels', async () => {
    let cancelled = false;
    let n = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (n++ < 200) c.enqueue(enc.encode(`data: ${'z'.repeat(100_000)}\n`)); // never a blank line
      },
      cancel() {
        cancelled = true;
      },
    });
    await expect(runEngineSearch(REQ, () => {}, new AbortController().signal, fetchReturning(sseResponse(body)), pageWith(TOKEN))).rejects.toMatchObject({
      kind: 'engine_stream',
    });
    expect(cancelled).toBe(true);
    expect(n).toBeLessThan(150);
  });
});

describe('runEngineSearch: consumer errors', () => {
  it('rethrows the exception of onEvent unchanged and cancels the stream', async () => {
    const boom = new Error('consumer bug');
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        c.enqueue(enc.encode(ev({ type: 'source_started', sourceId: 'a' })));
      },
      cancel() {
        cancelled = true;
      },
    });
    const err = await runEngineSearch(
      REQ,
      () => {
        throw boom;
      },
      new AbortController().signal,
      fetchReturning(sseResponse(body)),
      pageWith(TOKEN),
    ).catch((e: unknown) => e);
    expect(err).toBe(boom);
    expect(err).not.toBeInstanceOf(EngineClientError);
    expect(cancelled).toBe(true);
  });
});

describe('the client never logs', () => {
  it('writes nothing to the console during a normal run', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    try {
      await collect([ev({ type: 'source_started', sourceId: 'a' }), 'data: garbage\n\n', ev({ type: 'done' })]);
      await detectEngine(fetchReturning(() => jsonRes({ engine: true, sources: [] })), undefined, pageWith(TOKEN));
      for (const s of spies) expect(s).not.toHaveBeenCalled();
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });
});
