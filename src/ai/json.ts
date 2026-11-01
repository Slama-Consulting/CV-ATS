import { AiError } from '../types';

export function stripFences(raw: string): string {
  const t = raw.trim();
  const m = /^```[a-zA-Z]*\s*([\s\S]*?)\s*```$/.exec(t);
  return m ? m[1].trim() : t;
}

export function parseJsonObject(raw: string): Record<string, unknown> {
  let data: unknown;
  try {
    data = JSON.parse(stripFences(raw));
  } catch {
    throw new AiError('bad_response', 'invalid JSON');
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new AiError('bad_response', 'not an object');
  }
  return data as Record<string, unknown>;
}
