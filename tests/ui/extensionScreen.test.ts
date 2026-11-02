// @vitest-environment jsdom
// The extension block of the search screen: absent (hint, manual paste as before) and present
// (open all, countdown, read the tabs, text handed to the paste hook), with a fake client.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '../../src/ai/client';
import { setLang } from '../../src/i18n';
import type { ExtensionClient } from '../../src/search/extensionClient';
import type { ExtTabRead } from '../../src/search/extensionProtocol';
import type { OrchestratorDeps, SearchResult } from '../../src/search/orchestrator';
import { createApp, type AppDeps } from '../../src/ui/app';

const CV_TEXT = 'Jane Doe\njane@example.com\nExpérience\nDéveloppeuse Python chez Acme 2019 - 2023\nCompétences : Python, SQL, Docker.';
const EMPTY: SearchResult = { listings: [], sourceErrors: [], pasteSkipped: [], reportErrors: [] };
const $ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const $$ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T[] => Array.from(root.querySelectorAll<T>(sel));
async function flush(n = 6): Promise<void> {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
}
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function check(el: HTMLInputElement, on: boolean): void {
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function fakeExtension(opts: { present?: boolean; granted?: boolean; reads?: Record<string, ExtTabRead> } = {}) {
  const calls: string[] = [];
  const client: ExtensionClient = {
    ping: vi.fn(async () => (opts.present === false ? undefined : { version: 1, granted: opts.granted ?? true })),
    open: vi.fn(async (tabs: Array<{ sourceId: string; url: string }>) => {
      calls.push(`open ${tabs.map((t) => t.url).join(' ')}`);
      return tabs.map((t) => ({ sourceId: t.sourceId, status: 'opened' as const }));
    }),
    arm: vi.fn(async () => {
      calls.push('arm');
    }),
    readTab: vi.fn(async (id: string) => {
      calls.push(`read ${id}`);
      return opts.reads?.[id] ?? { sourceId: id, status: 'read' as const, text: `Mission Android chez ${id}. `.repeat(10), chars: 300 };
    }),
    forget: vi.fn(async () => {
      calls.push('forget');
    }),
  };
  return { client, calls };
}

let root: HTMLElement;
let destroy: (() => void) | undefined;

beforeEach(() => {
  setLang('fr');
  window.localStorage.clear();
  root = document.createElement('div');
  document.body.appendChild(root);
});
afterEach(() => {
  destroy?.();
  root.remove();
});

/** Tab → CV → titles → only Indeed and APEC (no engine) → launch; `run` drives askPaste. */
async function startWith(ext: ReturnType<typeof fakeExtension>, run: (deps: OrchestratorDeps) => Promise<unknown>, key = '') {
  const deps: Partial<AppDeps> = {
    createClient: vi.fn(() => ({ complete: vi.fn(), probe: vi.fn(), estimateCostEur: () => 0 }) as unknown as AiClient),
    runPipeline: vi.fn() as unknown as AppDeps['runPipeline'],
    extractDocument: async () => ({ text: CV_TEXT, pages: 1, hasText: true }),
    mountScene: vi.fn(() => ({ handle: vi.fn(), destroy: vi.fn() })),
    exportPdf: vi.fn(),
    confirm: vi.fn(() => false),
    storage: () => window.localStorage,
    runSearch: vi.fn(async (d: OrchestratorDeps) => {
      await run(d);
      return EMPTY;
    }) as unknown as AppDeps['runSearch'],
    detectEngine: async () => undefined,
    mountSearchScene: vi.fn(() => ({ handle: vi.fn(), destroy: vi.fn() })),
    extension: ext.client,
    extensionCountdownSeconds: 1,
  };
  const app = createApp(root, deps);
  destroy = () => app.destroy();
  $<HTMLButtonElement>(root, '#tab-jobs').click();
  await flush();
  type($(root, '#jcv-text'), CV_TEXT);
  if (key) type($(root, '#api-key'), key);
  $<HTMLButtonElement>(root, '#jobs-continue').click();
  await flush();
  for (const b of $$<HTMLInputElement>(root, '#jobs-sources input[type="checkbox"]')) {
    const label = root.querySelector(`label[for="${b.id}"]`)!.textContent;
    check(b, label === 'Indeed' || label === 'APEC');
  }
  $<HTMLButtonElement>(root, '#jobs-launch').click();
  await flush();
}

describe('without the extension', () => {
  it('shows the install hint and keeps the manual paste exactly as before', async () => {
    const ext = fakeExtension({ present: false });
    await startWith(ext, (d) => d.askPaste('indeed', new AbortController().signal));
    expect($(root, '#ext-missing').textContent).toContain('Extension non détectée');
    expect($$(root, '#ext-missing li').map((li) => li.textContent)[0]).toContain('chrome://extensions');
    expect($$(root, '#ext-panel')).toHaveLength(0);
    expect($$(root, '#paste-panel')).toHaveLength(1);
    expect(ext.client.open).not.toHaveBeenCalled();
  });
});

describe('with the extension', () => {
  it('opens the checked searches, counts down visibly, reads, and feeds the paste hook with the label of each source', async () => {
    const ext = fakeExtension();
    const got: Record<string, string | null> = {};
    await startWith(ext, async (d) => {
      got.indeed = await d.askPaste('indeed', new AbortController().signal);
      got.apec = await d.askPaste('apec', new AbortController().signal);
    });
    expect($$(root, '#ext-panel')).toHaveLength(1);
    expect($(root, '#ext-scope').textContent).toContain('première page de résultats');
    expect($<HTMLButtonElement>(root, '#ext-stop').disabled).toBe(true); // visible, nothing to stop yet
    expect($<HTMLButtonElement>(root, '#ext-read').disabled).toBe(true);

    $<HTMLButtonElement>(root, '#ext-open').click();
    await flush();
    expect(ext.calls[0]).toMatch(/^open https:\/\/www\.apec\.fr\/.* https:\/\/fr\.indeed\.com\/jobs\?q=/);
    expect($$(root, '#ext-tabs li').map((li) => li.getAttribute('data-state'))).toEqual(['opened', 'opened']);

    $<HTMLButtonElement>(root, '#ext-read').click();
    await flush(3);
    expect($(root, '#ext-count').textContent).toBe('1 s'); // the countdown is on screen
    expect($(root, '#ext-status').textContent).toContain('Lecture dans 1 s');
    expect($<HTMLButtonElement>(root, '#ext-stop').disabled).toBe(false);
    expect(ext.calls.filter((c) => c.startsWith('read'))).toEqual([]); // nothing read before the end
    await new Promise((r) => setTimeout(r, 1100));
    await flush();

    expect(ext.calls.filter((c) => c.startsWith('read'))).toEqual(['read apec', 'read indeed']);
    expect(got.indeed).toContain('chez indeed');
    expect(got.apec).toContain('chez apec');
    expect($$(root, '#paste-panel')).toHaveLength(0); // no manual paste was needed
  });

  it('a login wall or empty tab is named as such, no text is passed, the manual paste stays', async () => {
    const ext = fakeExtension({
      reads: { indeed: { sourceId: 'indeed', status: 'login_wall', chars: 30 }, apec: { sourceId: 'apec', status: 'empty', chars: 0 } },
    });
    let outcome: string | null | undefined;
    await startWith(ext, async (d) => {
      outcome = await d.askPaste('indeed', new AbortController().signal);
    });
    $<HTMLButtonElement>(root, '#ext-open').click();
    await flush();
    $<HTMLButtonElement>(root, '#ext-read').click();
    await new Promise((r) => setTimeout(r, 1200));
    await flush();
    const lines = $$(root, '#ext-tabs li').map((li) => li.textContent);
    expect(lines[0]).toContain('Page vide');
    expect(lines[1]).toContain('Connexion ou vérification suspectée');
    expect($(root, '#ext-status').textContent).toContain('Onglets lus : 0');
    expect(outcome).toBeUndefined(); // still waiting for the user
    expect($$(root, '#paste-panel')).toHaveLength(1);
    // the user can still paste by hand
    type($(root, '#paste-text'), 'Mission collée à la main');
    $<HTMLButtonElement>(root, '#paste-analyze').click();
    await flush();
    expect(outcome).toBe('Mission collée à la main');
  });

  it('cancel during the countdown reads nothing and says so', async () => {
    const ext = fakeExtension();
    await startWith(ext, (d) => d.askPaste('indeed', new AbortController().signal));
    $<HTMLButtonElement>(root, '#ext-open').click();
    await flush();
    $<HTMLButtonElement>(root, '#ext-read').click();
    await flush(3);
    $<HTMLButtonElement>(root, '#ext-stop').click();
    await new Promise((r) => setTimeout(r, 1200));
    await flush();
    expect(ext.calls.filter((c) => c.startsWith('read'))).toEqual([]);
    expect($(root, '#ext-count').textContent).toBe('');
    expect($$(root, '#paste-panel')).toHaveLength(1);
  });

  it('warns about the missing site permission and about the missing key', async () => {
    const ext = fakeExtension({ granted: false });
    await startWith(ext, (d) => d.askPaste('indeed', new AbortController().signal));
    expect($(root, '#ext-permission').textContent).toContain('Autoriser ces sites');
    expect($(root, '#ext-nokey').textContent).toContain('Sans clé');
  });

  it('an unreachable extension is an error line, not a silent zero', async () => {
    const ext = fakeExtension();
    ext.client.open = vi.fn(async () => Promise.reject(new Error('boom')));
    await startWith(ext, (d) => d.askPaste('indeed', new AbortController().signal));
    $<HTMLButtonElement>(root, '#ext-open').click();
    await flush();
    expect($(root, '#ext-error').textContent).toContain('ne répond pas');
  });

  it('is in English after the language switch, and the status line is a polite live region', async () => {
    const ext = fakeExtension();
    await startWith(ext, (d) => d.askPaste('indeed', new AbortController().signal));
    expect($(root, '#ext-status').getAttribute('aria-live')).toBe('polite');
    $<HTMLButtonElement>(root, '[data-lang="en"]').click();
    await flush();
    expect($(root, '#ext-open').textContent).toBe('Open all searches');
  });

  it('forgets the tabs when the search ends', async () => {
    const ext = fakeExtension();
    await startWith(ext, async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    await new Promise((r) => setTimeout(r, 60));
    await flush();
    expect(ext.calls).toContain('forget');
    expect($$(root, '#ext-panel')).toHaveLength(0);
  });
});
