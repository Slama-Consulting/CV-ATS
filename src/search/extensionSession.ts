// One "open all / read the open tabs" session with the browser extension. Pure logic, no DOM,
// no user-visible text: the screen turns the states below into words.
//
// Nothing here reads a site. The extension opens the tabs the user asked for; after the
// user's click on "read" and a visible countdown, it hands back the text of the tabs it opened.
// That text goes to the same pipeline as a pasted page (orchestrator askPaste): the model
// extracts quote-grounded offers from it, or the local rules read one listing without a key.
import { ExtensionClientError, type ExtReadStatus } from './extensionProtocol';
import type { ExtensionClient } from './extensionClient';

export type TabState =
  | 'idle'
  | 'opened'
  | 'reading'
  | 'read'
  | 'empty'
  | 'login_wall'
  | 'loading'
  | 'closed'
  | 'no_permission'
  | 'navigated_away'
  | 'failed'
  | 'refused'
  | 'not_tracked'
  /** The user dealt with this source by hand (pasted or skipped): it is no longer read. */
  | 'released';

export type SessionPhase = 'idle' | 'opening' | 'opened' | 'countdown' | 'reading' | 'done' | 'cancelled';

/** A problem with the session as a whole (not one tab). */
export type SessionError = 'gesture' | 'unavailable';

export interface ExtSource {
  id: string;
  label: string;
  /** https address to open (search page, else home page). */
  href: string;
  /** Opens the home page: the user has to run the search himself. */
  home: boolean;
}

export interface TabSnapshot {
  id: string;
  label: string;
  home: boolean;
  state: TabState;
  chars?: number;
  truncated?: boolean;
  /** Why the extension refused to open it (technical code, for the screen to translate). */
  reason?: string;
}

export interface SessionSnapshot {
  phase: SessionPhase;
  /** Seconds left, only during the countdown. */
  countdown: number;
  tabs: TabSnapshot[];
  error?: SessionError;
}

export interface SessionDeps {
  client: ExtensionClient;
  sources: ExtSource[];
  countdownSeconds?: number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  onChange?: (s: SessionSnapshot) => void;
}

const READ_STATE: Record<ExtReadStatus, TabState> = {
  read: 'read',
  empty: 'empty',
  login_wall: 'login_wall',
  loading: 'loading',
  closed: 'closed',
  no_permission: 'no_permission',
  navigated_away: 'navigated_away',
  failed: 'failed',
  not_tracked: 'not_tracked',
};

/** A tab in one of these states can be read (again) with a new click on "read". */
const READABLE: ReadonlySet<TabState> = new Set<TabState>(['opened', 'empty', 'login_wall', 'loading', 'failed', 'no_permission']);

function realSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export class ExtensionSession {
  private readonly deps: SessionDeps;
  private readonly seconds: number;
  private readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  private phase: SessionPhase = 'idle';
  private countdown = 0;
  private error: SessionError | undefined;
  private readonly tabs = new Map<string, TabSnapshot>();
  private readonly texts = new Map<string, string>();
  private readonly waiters = new Map<string, Array<(text: string) => void>>();
  private ctl: AbortController | undefined;
  private busy = false;

  constructor(deps: SessionDeps) {
    this.deps = deps;
    this.seconds = deps.countdownSeconds ?? 10;
    this.sleep = deps.sleep ?? realSleep;
    for (const s of deps.sources) this.tabs.set(s.id, { id: s.id, label: s.label, home: s.home, state: 'idle' });
  }

  snapshot(): SessionSnapshot {
    return {
      phase: this.phase,
      countdown: this.countdown,
      tabs: [...this.tabs.values()].map((t) => ({ ...t })),
      ...(this.error ? { error: this.error } : {}),
    };
  }

  private changed(): void {
    try {
      this.deps.onChange?.(this.snapshot());
    } catch {
      // a failing screen never breaks the session
    }
  }

  private setTab(id: string, patch: Partial<TabSnapshot>): void {
    const t = this.tabs.get(id);
    if (t) this.tabs.set(id, { ...t, ...patch });
  }

  /** Opens every source in its own tab. Call it from the click handler (the extension wants a fresh click). */
  async openAll(): Promise<void> {
    if (this.busy || this.phase === 'cancelled') return;
    this.busy = true;
    this.ctl = new AbortController();
    const { signal } = this.ctl;
    this.error = undefined;
    this.phase = 'opening';
    this.changed();
    try {
      const answers = await this.deps.client.open(
        this.deps.sources.map((s) => ({ sourceId: s.id, url: s.href })),
        signal,
      );
      if (signal.aborted) return;
      this.texts.clear();
      for (const t of this.tabs.values()) this.tabs.set(t.id, { id: t.id, label: t.label, home: t.home, state: 'idle' });
      for (const a of answers) {
        if (!this.tabs.has(a.sourceId)) continue;
        this.setTab(a.sourceId, { state: a.status === 'opened' ? 'opened' : a.status === 'refused' ? 'refused' : 'failed', ...(a.reason ? { reason: a.reason } : {}) });
      }
      this.phase = [...this.tabs.values()].some((t) => t.state === 'opened') ? 'opened' : 'idle';
    } catch (e) {
      if (signal.aborted) return;
      this.error = e instanceof ExtensionClientError && e.code === 'needs_user_gesture' ? 'gesture' : 'unavailable';
      this.phase = 'idle';
    } finally {
      this.busy = false;
      this.changed();
    }
  }

  /**
   * "Read the open tabs": tells the extension about the click, shows the countdown (so the pages
   * can finish loading), then reads the tabs one after another. Only the first results page the
   * user loaded in each tab is read: nothing is scrolled or paginated.
   */
  async readAll(): Promise<void> {
    if (this.busy || this.phase === 'cancelled') return;
    const targets = [...this.tabs.values()].filter((t) => READABLE.has(t.state));
    if (targets.length === 0) return;
    this.busy = true;
    this.ctl = new AbortController();
    const { signal } = this.ctl;
    this.error = undefined;
    try {
      await this.deps.client.arm(signal);
    } catch (e) {
      this.busy = false;
      if (!signal.aborted) {
        this.error = e instanceof ExtensionClientError && e.code === 'needs_user_gesture' ? 'gesture' : 'unavailable';
        this.changed();
      }
      return;
    }
    try {
      this.phase = 'countdown';
      for (let left = this.seconds; left > 0; left--) {
        this.countdown = left;
        this.changed();
        await this.sleep(1000, signal);
        if (signal.aborted) return;
      }
      this.countdown = 0;
      this.phase = 'reading';
      this.changed();
      for (const t of targets) {
        if (signal.aborted) return;
        // The user may have pasted this source by hand meanwhile.
        if (this.tabs.get(t.id)?.state === 'released') continue;
        this.setTab(t.id, { state: 'reading' });
        this.changed();
        try {
          const r = await this.deps.client.readTab(t.id, signal);
          if (signal.aborted) return;
          if (this.tabs.get(t.id)?.state === 'released') continue;
          this.setTab(t.id, {
            state: READ_STATE[r.status],
            ...(r.chars !== undefined ? { chars: r.chars } : {}),
            ...(r.truncated !== undefined ? { truncated: r.truncated } : {}),
          });
          if (r.status === 'read' && r.text) this.deliver(t.id, r.text);
        } catch {
          if (signal.aborted) return;
          this.setTab(t.id, { state: 'failed' });
        }
        this.changed();
      }
      this.phase = 'done';
    } finally {
      this.busy = false;
      if (!signal.aborted) this.changed();
    }
  }

  private deliver(id: string, text: string): void {
    this.texts.set(id, text);
    const ws = this.waiters.get(id);
    this.waiters.delete(id);
    for (const w of ws ?? []) w(text);
  }

  /**
   * Resolves with the text of a source when its tab has been read; never resolves otherwise
   * (the manual paste stays available). Gives up silently on abort.
   */
  waitForText(id: string, signal: AbortSignal): Promise<string> {
    const have = this.texts.get(id);
    if (have !== undefined) return Promise.resolve(have);
    return new Promise((resolve) => {
      if (signal.aborted) return;
      const list = this.waiters.get(id) ?? [];
      const w = (text: string): void => resolve(text);
      list.push(w);
      this.waiters.set(id, list);
      signal.addEventListener(
        'abort',
        () => {
          const cur = this.waiters.get(id);
          if (cur) this.waiters.set(id, cur.filter((x) => x !== w));
        },
        { once: true },
      );
    });
  }

  /** The source was handled by hand (pasted or skipped) or by the extension: stop reading it. */
  release(id: string): void {
    const t = this.tabs.get(id);
    if (t && t.state !== 'read') this.setTab(id, { state: 'released' });
    this.waiters.delete(id);
    this.changed();
  }

  /** Stops the countdown and any reading. The tabs stay open; the extension forgets them. */
  cancel(): void {
    if (this.phase === 'cancelled') return;
    this.ctl?.abort();
    this.phase = 'cancelled';
    this.countdown = 0;
    this.waiters.clear();
    this.busy = false;
    this.changed();
    void this.deps.client.forget();
  }

  /** Back to a usable state after a stop of the countdown/reading only (keeps what was read). */
  stopReading(): void {
    if (this.phase !== 'countdown' && this.phase !== 'reading') return;
    this.ctl?.abort();
    for (const t of this.tabs.values()) if (t.state === 'reading') this.setTab(t.id, { state: 'opened' });
    this.phase = 'opened';
    this.countdown = 0;
    this.busy = false;
    this.changed();
  }
}
