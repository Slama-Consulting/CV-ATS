// Panel side of the protocol spoken with the browser extension (extension/).
// The extension's side (validation of requests) lives in extension/lib/protocol.js: keep both in step.
// Everything that comes back is untrusted data: shapes are checked in extensionClient.ts.

export const EXT_CHANNEL = 'cvpanel-extension';
export const EXT_PROTOCOL_VERSION = 1;

/** What the extension says about one tab it was asked to read. */
export type ExtReadStatus =
  | 'read'
  | 'empty'
  | 'login_wall'
  | 'loading'
  | 'closed'
  | 'no_permission'
  | 'navigated_away'
  | 'failed'
  | 'not_tracked';

export type ExtOpenStatus = 'opened' | 'refused' | 'failed';

export interface ExtensionInfo {
  version: number;
  /** The user has granted access to the sites (toolbar popup). */
  granted: boolean;
}

export interface ExtOpenRequestTab {
  sourceId: string;
  url: string;
}

export interface ExtOpenedTab {
  sourceId: string;
  status: ExtOpenStatus;
  reason?: string;
}

export interface ExtTabRead {
  sourceId: string;
  status: ExtReadStatus;
  chars?: number;
  truncated?: boolean;
  /** Present for 'read' only. */
  text?: string;
}

export type ExtensionErrorKind =
  /** No answer at all: extension not installed, or this page is not one it serves. */
  | 'absent'
  | 'timeout'
  | 'bad_response'
  /** The extension answered with an error code; see `code`. */
  | 'refused'
  | 'aborted';

export class ExtensionClientError extends Error {
  readonly kind: ExtensionErrorKind;
  readonly code?: string;
  constructor(kind: ExtensionErrorKind, code?: string) {
    super(code ? `${kind}:${code}` : kind);
    this.name = 'ExtensionClientError';
    this.kind = kind;
    if (code !== undefined) this.code = code;
  }
}
