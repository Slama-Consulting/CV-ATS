import { randomBytes, timingSafeEqual } from 'node:crypto';

export type HeaderBag = Record<string, string | string[] | undefined>;

export function generateToken(): string {
  return randomBytes(24).toString('hex');
}

function header(headers: HeaderBag, name: string): string | undefined {
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name) {
      const v = headers[key];
      return typeof v === 'string' ? v : undefined;
    }
  }
  return undefined;
}

/** Constant-time, length-safe comparison. */
export function tokensEqual(given: string | undefined, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    // Still burn a comparison so timing does not depend on the length match.
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}

/** DNS-rebinding defence: the Host header must be the loopback address we listen on. */
export function isAllowedHost(headers: HeaderBag, port: number): boolean {
  const host = header(headers, 'host');
  if (host === undefined) return false;
  const h = host.toLowerCase();
  return h === `127.0.0.1:${port}` || h === `localhost:${port}`;
}

/** Host check, plus: Origin, when present, must be exactly the same origin (no token needed). */
export function isAllowedSameOrigin(headers: HeaderBag, port: number): boolean {
  if (!isAllowedHost(headers, port)) return false;
  const origin = header(headers, 'origin');
  const host = header(headers, 'host')!.toLowerCase();
  return origin === undefined || origin === `http://${host}`;
}

export function isAllowedRequest(headers: HeaderBag, token: string, port: number): boolean {
  if (!isAllowedSameOrigin(headers, port)) return false;
  return tokensEqual(header(headers, 'x-engine-token'), token);
}
