import { describe, expect, it, vi } from 'vitest';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, timingSafeEqual: vi.fn(actual.timingSafeEqual) };
});
import { timingSafeEqual } from 'node:crypto';
import { generateToken, isAllowedRequest, tokensEqual } from '../src/auth';

const T = 'a'.repeat(48);

describe('isAllowedRequest', () => {
  const ok = { host: '127.0.0.1:8787', 'x-engine-token': T };
  it('accepts 127.0.0.1 and localhost with the right port and token', () => {
    expect(isAllowedRequest(ok, T, 8787)).toBe(true);
    expect(isAllowedRequest({ ...ok, host: 'localhost:8787' }, T, 8787)).toBe(true);
    expect(isAllowedRequest({ ...ok, origin: 'http://127.0.0.1:8787' }, T, 8787)).toBe(true);
  });
  it('rejects a bad host, port, origin or token', () => {
    expect(isAllowedRequest({ ...ok, host: 'evil.example' }, T, 8787)).toBe(false);
    expect(isAllowedRequest({ ...ok, host: '127.0.0.1:9999' }, T, 8787)).toBe(false);
    expect(isAllowedRequest({ ...ok, host: '127.0.0.1' }, T, 8787)).toBe(false);
    expect(isAllowedRequest({ 'x-engine-token': T }, T, 8787)).toBe(false);
    expect(isAllowedRequest({ ...ok, origin: 'https://evil.example' }, T, 8787)).toBe(false);
    expect(isAllowedRequest({ ...ok, origin: 'null' }, T, 8787)).toBe(false);
    expect(isAllowedRequest({ ...ok, origin: 'http://localhost:8787' }, T, 8787)).toBe(false); // not equal to Host
    expect(isAllowedRequest({ host: ok.host }, T, 8787)).toBe(false);
    expect(isAllowedRequest({ ...ok, 'x-engine-token': 'b'.repeat(48) }, T, 8787)).toBe(false);
    expect(isAllowedRequest({ ...ok, 'x-engine-token': 'short' }, T, 8787)).toBe(false);
    expect(isAllowedRequest({ ...ok, 'x-engine-token': '' }, T, 8787)).toBe(false);
  });
});

describe('tokens', () => {
  it('generates 48 hex chars, different each time', () => {
    const a = generateToken();
    expect(a).toMatch(/^[0-9a-f]{48}$/);
    expect(generateToken()).not.toBe(a);
  });
  it('uses crypto.timingSafeEqual, also when the lengths differ', () => {
    const spy = vi.mocked(timingSafeEqual);
    spy.mockClear();
    expect(tokensEqual('aa', 'aa')).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(tokensEqual('a', 'aa')).toBe(false);
    expect(spy).toHaveBeenCalledTimes(2);
  });
  it('compares without throwing on length mismatch', () => {
    expect(tokensEqual('x', 'xx')).toBe(false);
    expect(tokensEqual(undefined, 'xx')).toBe(false);
    expect(tokensEqual('xx', 'xx')).toBe(true);
  });
});
