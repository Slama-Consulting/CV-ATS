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
