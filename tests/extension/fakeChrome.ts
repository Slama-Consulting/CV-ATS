// A fake of the few chrome.* calls the extension uses. Records every call so that tests can
// assert what the extension did NOT do (no navigation, no cookies, no other tab read).
import { allPermissionPatterns } from '../../extension/lib/hosts.js';

export interface FakeTab {
  id: number;
  url: string;
  status: 'loading' | 'complete';
  text: string;
  readyState?: string;
  /** The page's <a href> elements (address as the browser resolves it, visible label). */
  links?: Array<{ href: string; label: string }>;
}

export interface FakeChrome {
  chrome: any;
  tabs: Map<number, FakeTab>;
  /** Tabs that exist but were not opened by the extension. */
  foreign: Set<number>;
  calls: string[];
  granted: Set<string>;
  storage: Record<string, unknown>;
  executed: number[];
}

export function makeChrome(opts: { granted?: 'all' | 'none' | string[] } = {}): FakeChrome {
  const tabs = new Map<number, FakeTab>();
  const calls: string[] = [];
  const executed: number[] = [];
  const storage: Record<string, unknown> = {};
  const granted = new Set<string>(opts.granted === 'none' ? [] : Array.isArray(opts.granted) ? opts.granted : allPermissionPatterns());
  let nextId = 100;
  const chrome = {
    runtime: {
      id: 'ext-id',
      getManifest: () => ({ content_scripts: [{ matches: ['http://localhost:5173/*', 'http://127.0.0.1:8787/*'] }] }),
    },
    storage: {
      session: {
        get: async (k: string) => {
          calls.push('storage.get');
          return k in storage ? { [k]: structuredClone(storage[k]) } : {};
        },
        set: async (o: Record<string, unknown>) => {
          calls.push('storage.set');
          Object.assign(storage, structuredClone(o));
        },
      },
    },
    permissions: {
      contains: async ({ origins }: { origins: string[] }) => origins.every((o) => granted.has(o)),
    },
    tabs: {
      create: async ({ url, active }: { url: string; active?: boolean }) => {
        calls.push(`tabs.create ${url} active=${String(active)}`);
        const id = nextId++;
        tabs.set(id, { id, url, status: 'complete', text: '' });
        return { id };
      },
      get: async (id: number) => {
        calls.push('tabs.get');
        const t = tabs.get(id);
        if (!t) throw new Error('No tab with id');
        return { id: t.id, url: t.url, status: t.status };
      },
      update: async () => {
        calls.push('tabs.update');
      },
      remove: async () => {
        calls.push('tabs.remove');
      },
    },
    scripting: {
      executeScript: async ({ target, func, args }: { target: { tabId: number }; func: (...a: any[]) => unknown; args: any[] }) => {
        calls.push('scripting.executeScript');
        executed.push(target.tabId);
        const t = tabs.get(target.tabId);
        if (!t) throw new Error('No tab');
        const g = globalThis as unknown as { document?: unknown; location?: unknown };
        const old = g.document;
        const oldLocation = g.location;
        g.document = {
          body: { innerText: t.text },
          readyState: t.readyState ?? 'complete',
          querySelectorAll: () => (t.links ?? []).map((l) => ({ href: l.href, innerText: l.label, getAttribute: () => null })),
        };
        g.location = { hostname: new URL(t.url).hostname };
        try {
          return [{ result: func(...args) }];
        } finally {
          g.document = old;
          g.location = oldLocation;
        }
      },
    },
    cookies: new Proxy({}, { get: () => () => calls.push('COOKIES') }),
    webNavigation: new Proxy({}, { get: () => () => calls.push('NAVIGATION') }),
  };
  return { chrome, tabs, foreign: new Set(), calls, granted, storage, executed };
}

export const PANEL_SENDER = { id: 'ext-id', tab: { id: 1 }, frameId: 0, url: 'http://localhost:5173/', origin: 'http://localhost:5173' };
