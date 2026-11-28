// @vitest-environment jsdom
// "Trouver des missions", screen 3: the search never stays stuck at the sites to open
// (skip all, countdown), shows an estimate of the time left, and a skipped site can be
// pasted after the results. Driven through createApp with fake deps: no network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '../../src/ai/client';
import { setLang } from '../../src/i18n';
import type { SearchSceneEvent } from '../../src/scene/searchEvents';
import type { OrchestratorDeps, SearchInput, SearchResult } from '../../src/search/orchestrator';
import { createApp, type AppDeps } from '../../src/ui/app';

const CV_TEXT =
  'Jane Doe\njane@example.com\nExpérience\nDéveloppeuse Python chez Acme 2019 - 2023\nCompétences : Python, SQL, Docker, tests automatisés.';

type RunSearchFn = (deps: OrchestratorDeps, input: SearchInput, emit: (e: SearchSceneEvent) => void, signal: AbortSignal) => Promise<SearchResult>;

const empty = (): SearchResult => ({ listings: [], sourceErrors: [], pasteSkipped: [], reportErrors: [] });

let root: HTMLElement;
let app: { destroy(): void } | undefined;

function mount(run: RunSearchFn, over: Partial<AppDeps> = {}): void {
  root = document.createElement('div');
  document.body.appendChild(root);
  const client: AiClient = { complete: vi.fn(async () => '{}'), probe: vi.fn(async () => {}), estimateCostEur: () => 0 };
  app = createApp(root, {
    createClient: vi.fn(() => client),
    runPipeline: vi.fn() as unknown as AppDeps['runPipeline'],
    extractDocument: async () => ({ text: CV_TEXT, pages: 1, hasText: true }),
    mountScene: vi.fn(() => ({ handle: vi.fn(), destroy: vi.fn() })),
    loadModelFile: vi.fn(async () => []),
    exportPdf: vi.fn(),
    confirm: vi.fn(() => false),
    storage: () => window.localStorage,
    runSearch: run as unknown as AppDeps['runSearch'],
    detectEngine: async () => undefined,
    mountSearchScene: () => ({ handle: vi.fn(), destroy: vi.fn() }),
    ...over,
  });
}

const q = <T extends HTMLElement = HTMLElement>(sel: string): T | null => root.querySelector<T>(sel);
const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => {
  const el = q<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Tab → CV pasted → Continue → launch: lands on the search screen. */
async function search(): Promise<void> {
  $<HTMLButtonElement>('#tab-jobs').click();
  await flush();
  type($('#jcv-text'), CV_TEXT);
  $<HTMLButtonElement>('#jobs-continue').click();
  await flush();
  $<HTMLButtonElement>('#jobs-launch').click();
  await flush();
}

function pastingRun(ids: string[], got: (string | null)[], result: () => SearchResult = empty): RunSearchFn {
  return async (deps, _input, emit, signal) => {
    for (const id of ids) {
      emit({ type: 'links_waiting', sourceId: id });
      const text = await deps.askPaste(id, signal);
      got.push(text);
      emit({ type: text === null ? 'links_skipped' : 'links_pasted', sourceId: id });
    }
    return result();
  };
}

beforeEach(() => {
  setLang('fr');
  window.localStorage.clear();
});

afterEach(() => {
  app?.destroy();
  app = undefined;
  root?.remove();
});

describe('the search does not stay stuck at the sites to open', () => {
  it('"Passer tous les sites restants" skips this site and every following one', async () => {
    const got: (string | null)[] = [];
    mount(pastingRun(['indeed', 'apec', 'upwork'], got));
    await search();
    expect($('#paste-title').textContent).toBe('Résultats de Indeed');
    $<HTMLButtonElement>('#paste-skip-all').click();
    await flush();
    expect(got).toEqual([null, null, null]);
    expect(q('#paste-panel')).toBeNull();
    expect(q('#jobs-summary')).not.toBeNull();
  });

  it('"Passer cette source" still skips one site only', async () => {
    const got: (string | null)[] = [];
    mount(pastingRun(['indeed', 'apec'], got));
    await search();
    $<HTMLButtonElement>('#paste-skip').click();
    await flush();
    expect(got).toEqual([null]);
    expect($('#paste-title').textContent).toBe('Résultats de APEC');
  });

  it('skips the sites by itself when nobody touches the panel', async () => {
    const got: (string | null)[] = [];
    mount(pastingRun(['indeed', 'apec'], got), { pasteAutoSkipSeconds: 1 });
    await search();
    expect($('#paste-auto').textContent).toContain('dans 1 s');
    await wait(1150);
    await flush();
    expect(got).toEqual([null, null]);
    expect(q('#jobs-summary')).not.toBeNull();
  });

  it('waits for the user as soon as they type, for this site and the next ones', async () => {
    const got: (string | null)[] = [];
    mount(pastingRun(['indeed', 'apec'], got), { pasteAutoSkipSeconds: 1 });
    await search();
    type($<HTMLTextAreaElement>('#paste-text'), 'Développeur Python freelance, 500 €/j, télétravail complet, mission longue.');
    expect($('#paste-auto').hidden).toBe(true);
    await wait(1150);
    expect(got).toEqual([]);
    $<HTMLButtonElement>('#paste-analyze').click();
    await flush();
    expect(got).toHaveLength(1);
    // The next site has no countdown either.
    expect($('#paste-title').textContent).toBe('Résultats de APEC');
    expect(q('#paste-auto')).toBeNull();
  });
});

describe('time left', () => {
  it('shows an estimate while the search runs, and nothing once it is over', async () => {
    let finish: (r: SearchResult) => void = () => {};
    let now = 1_000_000;
    mount(
      async (_deps, _input, emit) => {
        emit({ type: 'scoring_started' });
        emit({ type: 'scoring_done', count: 4 });
        return new Promise<SearchResult>((resolve) => {
          finish = resolve;
        });
      },
      { now: () => now },
    );
    await search();
    // No key in this run: no report to write, only a few seconds left.
    expect($('#jobs-eta').textContent).toBe('Temps restant estimé : quelques secondes');
    now += 5000;
    finish(empty());
    await flush();
    expect($('#jobs-eta').hidden).toBe(true);
  });

  it('says when the search is waiting for the user', async () => {
    mount(pastingRun(['indeed'], []));
    await search();
    expect($('#jobs-eta').textContent).toBe('En attente de vous (site à ouvrir). Ensuite, environ quelques secondes.');
  });
});

describe('a skipped site pasted after the results', () => {
  const skipped = (): SearchResult => ({ listings: [], sourceErrors: [], pasteSkipped: ['indeed', 'apec'], reportErrors: [] });
  const OFFER = 'Développeuse Python senior\nFreelance, 550 €/j, télétravail complet, mission de six mois chez un éditeur.';

  it('adds its offer to the list and removes the site from those left to add', async () => {
    mount(async () => skipped());
    await search();
    expect($('#jobs-summary-msg').textContent).toBe('Recherche terminée : aucune offre retenue.');
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.jobs-late__add'));
    expect(buttons.map((b) => b.textContent)).toEqual(['Ajouter Indeed', 'Ajouter APEC']);
    buttons[0]!.click();
    await flush();
    expect($('#paste-title').textContent).toBe('Résultats de Indeed');
    // No countdown and no "skip all" outside a running search.
    expect(q('#paste-auto')).toBeNull();
    expect(q('#paste-skip-all')).toBeNull();
    type($<HTMLTextAreaElement>('#paste-text'), OFFER);
    $<HTMLButtonElement>('#paste-analyze').click();
    await flush();
    expect($('#jobs-late-status').textContent).toBe('Indeed : 1 offre(s) ajoutée(s).');
    expect($('#jobs-summary-msg').textContent).toBe('Recherche terminée : 1 offre(s) retenue(s).');
    expect(Array.from(root.querySelectorAll('.jobs-late__add')).map((b) => b.textContent)).toEqual(['Ajouter APEC']);
    $<HTMLButtonElement>('#jobs-see-offers').click();
    await flush();
    expect(root.textContent).toContain('Développeuse Python senior');
  });

  it('closing the panel adds nothing', async () => {
    mount(async () => skipped());
    await search();
    root.querySelector<HTMLButtonElement>('.jobs-late__add')!.click();
    await flush();
    $<HTMLButtonElement>('#paste-skip').click();
    await flush();
    expect(q('#paste-panel')).toBeNull();
    expect(root.querySelectorAll('.jobs-late__add')).toHaveLength(2);
    expect($('#jobs-late-status').hidden).toBe(true);
  });

  it('a text too short to be an offer is reported, the site stays available', async () => {
    mount(async () => skipped());
    await search();
    root.querySelector<HTMLButtonElement>('.jobs-late__add')!.click();
    await flush();
    type($<HTMLTextAreaElement>('#paste-text'), 'trop court');
    $<HTMLButtonElement>('#paste-analyze').click();
    await flush();
    expect($('#jobs-late-status').textContent).toBe('Indeed : aucune offre nouvelle reconnue dans le texte collé.');
    expect(root.querySelectorAll('.jobs-late__add')).toHaveLength(2);
  });
});
