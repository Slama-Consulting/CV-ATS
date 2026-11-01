import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClient } from '../../src/ai/client';
import { AiError } from '../../src/types';

function mockFetch(impl: () => Promise<Response> | Response) {
  vi.stubGlobal('fetch', vi.fn(async () => impl()));
}

function errorResponse(status: number, message: string): Response {
  return new Response(
    JSON.stringify({ type: 'error', error: { type: 'api_error', message } }),
    { status, headers: { 'content-type': 'application/json' } },
  );
}

async function kindOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(AiError);
    return (e as AiError).kind;
  }
  throw new Error('expected rejection');
}

afterEach(() => vi.unstubAllGlobals());

describe('probe', () => {
  it('resolves on a valid response', async () => {
    mockFetch(() =>
      new Response(
        JSON.stringify({
          id: 'msg_1', type: 'message', role: 'assistant', model: 'm',
          content: [{ type: 'text', text: 'ok' }],
          stop_reason: 'end_turn', stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    await expect(createClient('k').probe()).resolves.toBeUndefined();
  });

  it('401 -> invalid_key', async () => {
    mockFetch(() => errorResponse(401, 'invalid x-api-key'));
    expect(await kindOf(createClient('k').probe())).toBe('invalid_key');
  });

  it('402 -> no_credit', async () => {
    mockFetch(() => errorResponse(402, 'payment required'));
    expect(await kindOf(createClient('k').probe())).toBe('no_credit');
  });

  it('400 mentioning credit -> no_credit', async () => {
    mockFetch(() => errorResponse(400, 'Your credit balance is too low'));
    expect(await kindOf(createClient('k').probe())).toBe('no_credit');
  });

  it('429 -> rate_limit', async () => {
    mockFetch(() => errorResponse(429, 'slow down'));
    expect(await kindOf(createClient('k').probe())).toBe('rate_limit');
  });

  it('fetch failure -> network', async () => {
    mockFetch(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await kindOf(createClient('k').probe())).toBe('network');
  });

  it('response without text -> bad_response', async () => {
    mockFetch(() =>
      new Response(
        JSON.stringify({
          id: 'msg_1', type: 'message', role: 'assistant', model: 'm',
          content: [],
          stop_reason: 'end_turn', stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 0 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    expect(await kindOf(createClient('k').probe())).toBe('bad_response');
  });
});

describe('complete: JSON instruction only with schemaName', () => {
  function okResponse(): Response {
    return new Response(
      JSON.stringify({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'm',
        content: [{ type: 'text', text: 'ok' }],
        stop_reason: 'end_turn', stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }

  function recordSystem(): { systems: string[] } {
    const systems: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { system?: string };
        systems.push(String(body.system ?? ''));
        return okResponse();
      }),
    );
    return { systems };
  }

  it('without schemaName the system prompt is sent unchanged (no JSON instruction)', async () => {
    const { systems } = recordSystem();
    await createClient('k').complete({ system: 'Écris du Markdown.', user: 'cv', maxTokens: 10 });
    expect(systems).toEqual(['Écris du Markdown.']);
    expect(systems[0]).not.toMatch(/json/i);
  });

  it('with schemaName a JSON instruction naming the schema is appended', async () => {
    const { systems } = recordSystem();
    await createClient('k').complete({ system: 'Analyse.', user: 'cv', schemaName: 'room_review', maxTokens: 10 });
    expect(systems[0].startsWith('Analyse.')).toBe(true);
    expect(systems[0]).toMatch(/JSON/);
    expect(systems[0]).toContain('room_review');
  });
});

describe('lazy SDK import', () => {
  function okFetch() {
    mockFetch(() =>
      new Response(
        JSON.stringify({
          id: 'msg_1', type: 'message', role: 'assistant', model: 'm',
          content: [{ type: 'text', text: 'ok' }],
          stop_reason: 'end_turn', stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
  }

  it('a failed SDK import maps to AiError network', async () => {
    okFetch();
    const importer = vi.fn(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    expect(await kindOf(createClient('k', importer).probe())).toBe('network');
  });

  it('a failed import is not cached: the next call retries and succeeds', async () => {
    okFetch();
    let n = 0;
    const importer = vi.fn(async () => {
      n += 1;
      if (n === 1) throw new TypeError('offline');
      return (await import('@anthropic-ai/sdk')).default;
    });
    const client = createClient('k', importer);
    expect(await kindOf(client.probe())).toBe('network');
    await expect(client.probe()).resolves.toBeUndefined();
    // A new client (e.g. after re-typing the key) reuses the successful load: no third import.
    await expect(createClient('k2', importer).probe()).resolves.toBeUndefined();
    expect(importer).toHaveBeenCalledTimes(2);
  });

  it('concurrent calls share one in-flight import, fail together, then both succeed on retry', async () => {
    okFetch();
    let n = 0;
    let fail!: (e: unknown) => void;
    const importer = vi.fn(() => {
      n += 1;
      if (n === 1) return new Promise<never>((_, reject) => (fail = reject));
      return import('@anthropic-ai/sdk').then((m) => m.default);
    });
    const client = createClient('k', importer);
    const a = kindOf(client.probe());
    const b = kindOf(client.complete({ system: 's', user: 'u', maxTokens: 5 }));
    await new Promise((r) => setTimeout(r, 0));
    expect(importer).toHaveBeenCalledTimes(1);
    fail(new TypeError('offline'));
    expect(await a).toBe('network');
    expect(await b).toBe('network');
    const [c, d] = await Promise.all([client.probe(), client.complete({ system: 's', user: 'u', maxTokens: 5 })]);
    expect(c).toBeUndefined();
    expect(d).toBe('ok');
    expect(importer).toHaveBeenCalledTimes(2);
  });
});

describe('truncation, overload, timeout, retries and abort (I-1, I-2)', () => {
  type Sdk = typeof import('@anthropic-ai/sdk').default;

  function message(stop: string) {
    return {
      id: 'msg_1', type: 'message', role: 'assistant', model: 'm',
      content: [{ type: 'text', text: 'partial' }],
      stop_reason: stop, stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    };
  }

  /** A fake SDK class recording the constructor options and each request's options. */
  async function fakeSdk(create: (body: unknown, opts: unknown) => Promise<unknown>) {
    const Real = (await import('@anthropic-ai/sdk')).default;
    const seen: { ctor?: Record<string, unknown>; requests: Array<Record<string, unknown>> } = { requests: [] };
    class Fake {
      static APIError = Real.APIError;
      static APIConnectionTimeoutError = Real.APIConnectionTimeoutError;
      static APIUserAbortError = Real.APIUserAbortError;
      messages = {
        create: (body: unknown, opts: Record<string, unknown>) => {
          seen.requests.push(opts ?? {});
          return create(body, opts);
        },
      };
      constructor(o: Record<string, unknown>) {
        seen.ctor = o;
      }
    }
    return { importer: async () => Fake as unknown as Sdk, seen, Real };
  }

  it("stop_reason 'max_tokens' -> truncated", async () => {
    mockFetch(() => new Response(JSON.stringify(message('max_tokens')), { status: 200, headers: { 'content-type': 'application/json' } }));
    expect(await kindOf(createClient('k').complete({ system: 's', user: 'u', maxTokens: 5 }))).toBe('truncated');
  });

  it('5xx and 529 -> overloaded, after the SDK retries (2 retries)', async () => {
    const f = vi.fn(async () =>
      new Response(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }), {
        status: 529,
        headers: { 'content-type': 'application/json', 'retry-after-ms': '1' },
      }),
    );
    vi.stubGlobal('fetch', f);
    expect(await kindOf(createClient('k').probe())).toBe('overloaded');
    expect(f).toHaveBeenCalledTimes(3);
    mockFetch(() => errorResponse(500, 'internal'));
    expect(await kindOf(createClient('k', undefined, { maxRetries: 0 }).probe())).toBe('overloaded');
  });

  it('a request timeout -> timeout', async () => {
    const { importer, Real } = await fakeSdk(async () => {
      throw new Real.APIConnectionTimeoutError();
    });
    expect(await kindOf(createClient('k', importer).probe())).toBe('timeout');
  });

  it('configures a ~90 s timeout and 2 SDK retries, and forwards the abort signal', async () => {
    const { importer, seen } = await fakeSdk(async () => message('end_turn'));
    const ctl = new AbortController();
    await createClient('k', importer).complete({ system: 's', user: 'u', maxTokens: 10, signal: ctl.signal });
    expect(seen.ctor).toMatchObject({ maxRetries: 2, timeout: 90_000 });
    expect(seen.requests[0].signal).toBe(ctl.signal);
    expect(seen.requests[0].timeout).toBeGreaterThanOrEqual(90_000);
  });
});
