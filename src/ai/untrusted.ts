export const MAX_CV_CHARS = 30000;
export const MAX_OFFER_CHARS = 8000;

const MARKER = '\n[…tronqué / truncated]';

// Truncate at a line boundary so that the result (marker included) is <= max chars.
export function capAtLine(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = Math.max(0, max - MARKER.length);
  let cut = text.slice(0, room);
  const nl = cut.lastIndexOf('\n');
  if (nl > 0) cut = cut.slice(0, nl);
  return cut.trimEnd() + MARKER;
}

// Wrap untrusted text in <tag>…</tag>. Every "<" and ">" inside is replaced by a
// lookalike angle quote, so no tag variant (case, spaces) can close the block.
export function fenceUntrusted(tag: string, text: string): string {
  const safe = text.replace(/</g, '‹').replace(/>/g, '›');
  return `<${tag}>\n${safe}\n</${tag}>`;
}
