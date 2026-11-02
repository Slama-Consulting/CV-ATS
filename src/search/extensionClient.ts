// Client of the browser extension (extension/), through its bridge content script on this page.
// Page -> bridge: window.postMessage({ channel, dir: 'req', id, payload }, origin)
// Bridge -> page: window.postMessage({ channel, dir: 'res', id, response }, origin)
//
// - Without the extension nothing answers: detection is a ping with a timeout, never an error.
// - Errors are typed codes (no user-visible text here; wording lives in the UI layer).
// - Everything read back is untrusted data: shapes are checked, strings stay strings.
import { MAX_PASTE_CHARS } from './parsePaste';
import {
  EXT_CHANNEL,
  ExtensionClientError,
  type ExtensionInfo,
  type ExtOpenedTab,
  type ExtOpenRequestTab,
  type ExtOpenStatus,
  type ExtReadStatus,
  type ExtTabRead,
} from './extensionProtocol';

export interface ExtensionClient {
  /** `undefined` = no extension on this page. Never rejects. */
  ping(signal?: AbortSignal): Promise<ExtensionInfo | undefined>;
  /** Opens one tab per address (the extension re-checks every one). Needs a fresh click. */
  open(tabs: ExtOpenRequestTab[], catalogueHosts: string[], signal?: AbortSignal): Promise<ExtOpenedTab[]>;
  /** Tells the extension the user just clicked "read". Needs a fresh click. */
  arm(signal?: AbortSignal): Promise<void>;
  readTab(sourceId: string, signal?: AbortSignal): Promise<ExtTabRead>;
  /** Makes the extension forget the tabs it opened (it does not close them). Best effort. */
  forget(): Promise<void>;
}

export interface ExtensionClientOptions {
  win?: Window;
  pingTimeoutMs?: number;
  /** Reading waits for a page to load (the extension caps that at 8 s): generous. */
  requestTimeoutMs?: number;
}

const MAX_ID_CHARS = 60;
const MAX_REASON_CHARS = 40;
const OPEN_STATUSES: ReadonlySet<unknown> = new Set<ExtOpenStatus>(['opened', 'refused', 'failed']);
const READ_STATUSES: ReadonlySet<unknown> = new Set<ExtReadStatus>([
  'read',
  'empty',
  'login_wall',
  'loading',
  'closed',
  'no_permission',
  'off_site',
  'failed',
  'not_tracked',
]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function newId(): string {
  const c = globalThis.crypto;
  return c && typeof c.randomUUID === 'function' ? c.randomUUID() : `r${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

/** The panel's origin, from the address of the page (the same value the bridge compares to). */
function originOf(win: Window): string {
  return win.location.origin;
}

export function createExtensionClient(opts: ExtensionClientOptions = {}): ExtensionClient {
  const win = opts.win ?? window;
  const pingTimeoutMs = opts.pingTimeoutMs ?? 1200;
  const requestTimeoutMs = opts.requestTimeoutMs ?? 25_000;

  function request(payload: unknown, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(new ExtensionClientError('aborted'));
      const id = newId();
      const origin = originOf(win);
      const done = (fn: () => void): void => {
        clearTimeout(timer);
        win.removeEventListener('message', onMessage);
        signal?.removeEventListener('abort', onAbort);
        fn();
      };
      const onMessage = (ev: Event): void => {
        const e = ev as MessageEvent;
        if (e.source !== win || e.origin !== origin) return;
        const d: unknown = e.data;
        if (!isRecord(d) || d.channel !== EXT_CHANNEL || d.dir !== 'res' || d.id !== id) return;
        done(() => resolve(d.response));
      };
      const onAbort = (): void => done(() => reject(new ExtensionClientError('aborted')));
      const timer = setTimeout(() => done(() => reject(new ExtensionClientError('timeout'))), timeoutMs);
      win.addEventListener('message', onMessage);
      signal?.addEventListener('abort', onAbort, { once: true });
      win.postMessage({ channel: EXT_CHANNEL, dir: 'req', id, payload }, origin);
    });
  }

  /** The extension's answer, or a typed error. */
  async function call(payload: unknown, type: string, timeoutMs: number, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const res = await request(payload, timeoutMs, signal);
    if (!isRecord(res) || typeof res.ok !== 'boolean') throw new ExtensionClientError('bad_response');
    if (!res.ok) throw new ExtensionClientError('refused', typeof res.error === 'string' ? res.error.slice(0, MAX_REASON_CHARS) : 'unknown');
    if (res.type !== type) throw new ExtensionClientError('bad_response');
    return res;
  }

  return {
    async ping(signal) {
      try {
        const r = await call({ type: 'ping' }, 'pong', pingTimeoutMs, signal);
        if (typeof r.version !== 'number' || typeof r.granted !== 'boolean') return undefined;
        return { version: r.version, granted: r.granted };
      } catch {
        return undefined;
      }
    },

    async open(tabs, catalogueHosts, signal) {
      const r = await call({ type: 'open', tabs, catalogueHosts }, 'opened', requestTimeoutMs, signal);
      if (!Array.isArray(r.tabs)) throw new ExtensionClientError('bad_response');
      const out: ExtOpenedTab[] = [];
      for (const t of r.tabs) {
        if (!isRecord(t) || typeof t.sourceId !== 'string' || t.sourceId.length > MAX_ID_CHARS || !OPEN_STATUSES.has(t.status)) {
          throw new ExtensionClientError('bad_response');
        }
        out.push({
          sourceId: t.sourceId,
          status: t.status as ExtOpenStatus,
          ...(typeof t.reason === 'string' ? { reason: t.reason.slice(0, MAX_REASON_CHARS) } : {}),
        });
      }
      return out;
    },

    async arm(signal) {
      await call({ type: 'arm' }, 'armed', requestTimeoutMs, signal);
    },

    async readTab(sourceId, signal) {
      const r = await call({ type: 'read', sourceId }, 'tab', requestTimeoutMs, signal);
      if (r.sourceId !== sourceId || !READ_STATUSES.has(r.status)) throw new ExtensionClientError('bad_response');
      const status = r.status as ExtReadStatus;
      const out: ExtTabRead = { sourceId, status };
      if (typeof r.chars === 'number' && Number.isFinite(r.chars)) out.chars = r.chars;
      if (typeof r.truncated === 'boolean') out.truncated = r.truncated;
      // The text is only taken from a 'read' answer, and capped again here.
      if (status === 'read') {
        if (typeof r.text !== 'string' || r.text.trim() === '') throw new ExtensionClientError('bad_response');
        out.text = r.text.slice(0, MAX_PASTE_CHARS);
      }
      return out;
    },

    async forget() {
      try {
        await call({ type: 'forget' }, 'forgotten', 3000);
      } catch {
        // best effort: the extension forgets by itself when the next search opens its tabs
      }
    },
  };
}
