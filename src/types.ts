export type Lang = 'fr' | 'en';

export interface ExtractedDoc {
  text: string;
  pages: number;
  hasText: boolean;
  images?: string[];
}

export interface Offer {
  text: string;
  title?: string;
  lang: Lang;
}

export type RoomId =
  | 'ats'
  | 'recruiter'
  | 'managerCeo'
  | 'colleagueRival'
  | 'reportScore'
  | 'writer';

export interface Finding {
  quote: string;
  problem: string;
  flaggedBy: string[];
  severity: 1 | 2 | 3 | 4 | 5;
}

export interface RoomResult {
  room: RoomId;
  verdict: string;
  findings: Finding[];
  /** Model findings discarded because their quote was not grounded in the CV. */
  droppedCount?: number;
  raw?: unknown;
}

/** Every AI error kind; each one has a label in `scene.error.*` and `ui.key.error.*` (fr and en). */
export const AI_ERROR_KINDS = [
  'invalid_key',
  'no_credit',
  'rate_limit',
  'network',
  'bad_response',
  /** The reply hit max_tokens (stop_reason "max_tokens"). */
  'truncated',
  /** HTTP 5xx / 529 after the SDK retries. */
  'overloaded',
  /** The request timed out. */
  'timeout',
] as const;

export type AiErrorKind = (typeof AI_ERROR_KINDS)[number];

export class AiError extends Error {
  kind: AiErrorKind;
  constructor(kind: AiErrorKind, message?: string) {
    super(message ?? kind);
    this.name = 'AiError';
    this.kind = kind;
  }
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; dataUrl: string };
