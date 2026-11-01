import type { BrowserLike, PageLike } from '../src/browser';

export interface FakeResponse {
  status?: number | null;
  /** Final url after redirects; defaults to the requested one. */
  url?: string;
  html?: string;
  /** goto rejects with this message (a network error). */
  throws?: string;
  /** goto never answers until the browser is closed (then it rejects). */
  hang?: boolean;
}

export interface FakeBrowser {
  browser: BrowserLike;
  /** Chronological log: `goto:<url>` and `sleep:<ms>` (the latter pushed by `sleep` below). */
  events: string[];
  gotos(): string[];
  isClosed(): boolean;
  opened(): number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** A browser that never touches the network: `route` answers each requested url. */
export function fakeBrowser(route: (url: string, nth: number) => FakeResponse): FakeBrowser {
  const events: string[] = [];
  let closed = false;
  let pages = 0;
  const waiting = new Set<(e: Error) => void>();
  let last = '';
  const page: PageLike = {
    async goto(url) {
      if (closed) throw new Error('browser closed');
      events.push(`goto:${url}`);
      const nth = events.filter((e) => e.startsWith('goto:')).length;
      const r = route(url, nth);
      if (r.hang) {
        await new Promise<never>((_, reject) => waiting.add(reject));
      }
      if (r.throws !== undefined) throw new Error(r.throws);
      last = r.html ?? '';
      return { status: r.status === undefined ? 200 : r.status, url: r.url ?? url };
    },
    async content() {
      if (closed) throw new Error('browser closed');
      return last;
    },
    async close() {},
  };
  const browser: BrowserLike = {
    async newPage() {
      if (closed) throw new Error('browser closed');
      pages++;
      return page;
    },
    async close() {
      closed = true;
      for (const reject of waiting) reject(new Error('browser closed'));
      waiting.clear();
    },
  };
  return {
    browser,
    events,
    gotos: () => events.filter((e) => e.startsWith('goto:')).map((e) => e.slice(5)),
    isClosed: () => closed,
    opened: () => pages,
    sleep: async (ms) => {
      events.push(`sleep:${ms}`);
    },
  };
}
