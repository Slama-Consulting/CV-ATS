// @vitest-environment jsdom
// "Trouver des missions": the tab, screen 2 (titles and settings) and screen 3 (animated
// search and pasting), driven through createApp with fake deps: no network, no timers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '../../src/ai/client';
import { setLang } from '../../src/i18n';
import type { SearchSceneEvent } from '../../src/scene/searchEvents';
import { setSourceLabelResolver, sourceLabel } from '../../src/scene/searchEvents';
import { estimateSearchCostRangeEur, type OrchestratorDeps, type SearchInput, type SearchResult } from '../../src/search/orchestrator';
import { PROFILE_KEY } from '../../src/search/profile';
import { CUSTOM_SOURCES_KEY, DEFAULT_SOURCES } from '../../src/search/sources';
import { RUNS_KEY } from '../../src/search/store';
import { estimateTitlesCostEur, suggestTitles } from '../../src/search/titles';
import type { Listing, ScoredListing, SearchProfile } from '../../src/search/types';
import { createApp, type AppDeps } from '../../src/ui/app';
import { formatEur } from '../../src/ui/cvInput';

const CV_TEXT =
  'Jane Doe\njane@example.com\nExpérience\nDéveloppeuse Python chez Acme 2019 - 2023\nCompétences : Python, SQL, Docker, tests automatisés.';

type RunSearchFn = (deps: OrchestratorDeps, input: SearchInput, emit: (e: SearchSceneEvent) => void, signal: AbortSignal) => Promise<SearchResult>;

function fakeClient(complete: () => Promise<string> = async () => '{}'): AiClient {
  return {
    complete: vi.fn(complete),
    probe: vi.fn(async () => {}),
    estimateCostEur: (chars: number, out: number) => (chars / 3.5 + out * 5) / 1e6,
  };
}

const EMPTY: SearchResult = { listings: [], sourceErrors: [], pasteSkipped: [], reportErrors: [] };

interface Harness {
  root: HTMLElement;
  runSearch: ReturnType<typeof vi.fn>;
  detectEngine: ReturnType<typeof vi.fn>;
  runEngineSearch: ReturnType<typeof vi.fn>;
  searchScene: { handle: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> };
  mountSearchScene: ReturnType<typeof vi.fn>;
  client: AiClient;
  app: { destroy(): void };
}

let current: Harness | undefined;

function mount(
  opts: { run?: RunSearchFn; engine?: { sources: { id: string; label: string }[] } | 'reject'; client?: AiClient } = {},
): Harness {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const searchScene = { handle: vi.fn(), destroy: vi.fn() };
  const runSearch = vi.fn(opts.run ?? (async () => EMPTY));
  const detectEngine = vi.fn(async () => {
    if (opts.engine === 'reject') throw new Error('boom');
    return opts.engine;
  });
  const runEngineSearch = vi.fn(async () => 'done' as const);
  const mountSearchScene = vi.fn(() => searchScene);
  const client = opts.client ?? fakeClient();
  const deps: Partial<AppDeps> = {
    createClient: vi.fn(() => client),
    runPipeline: vi.fn() as unknown as AppDeps['runPipeline'],
    extractDocument: async () => ({ text: CV_TEXT, pages: 1, hasText: true }),
    mountScene: vi.fn(() => ({ handle: vi.fn(), destroy: vi.fn() })),
    loadModelFile: vi.fn(async () => []),
    exportPdf: vi.fn(),
    confirm: vi.fn(() => false),
    storage: () => window.localStorage,
    runSearch: runSearch as unknown as AppDeps['runSearch'],
    detectEngine,
    runEngineSearch: runEngineSearch as unknown as AppDeps['runEngineSearch'],
    mountSearchScene,
  };
  const app = createApp(root, deps);
  current = { root, runSearch, detectEngine, runEngineSearch, searchScene, mountSearchScene, client, app };
  return current;
}

const $ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const $$ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T[] => Array.from(root.querySelectorAll<T>(sel));

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function choose(el: HTMLSelectElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function check(el: HTMLInputElement, on: boolean): void {
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

async function openJobs(h: Harness): Promise<void> {
  $<HTMLButtonElement>(h.root, '#tab-jobs').click();
  await flush();
}

/** Tab → CV pasted → Continue: lands on screen 2. */
async function toTitles(h: Harness, key = ''): Promise<void> {
  await openJobs(h);
  type($(h.root, '#jcv-text'), CV_TEXT);
  if (key) type($(h.root, '#api-key'), key);
  $<HTMLButtonElement>(h.root, '#jobs-continue').click();
  await flush();
}

function titleBoxes(h: Harness): HTMLInputElement[] {
  return $$<HTMLInputElement>(h.root, '#jobs-titles input[type="checkbox"]');
}
function titleTexts(h: Harness): string[] {
  return titleBoxes(h).map((b) => h.root.querySelector(`label[for="${b.id}"]`)!.textContent!);
}
function checkedTitles(h: Harness): string[] {
  return titleBoxes(h)
    .filter((b) => b.checked)
    .map((b) => h.root.querySelector(`label[for="${b.id}"]`)!.textContent!);
}
function sourceBox(h: Harness, label: string): HTMLInputElement {
  const box = $$<HTMLInputElement>(h.root, '#jobs-sources input[type="checkbox"]').find(
    (b) => h.root.querySelector(`label[for="${b.id}"]`)?.textContent === label,
  );
  if (!box) throw new Error(`no source ${label}`);
  return box;
}
function checkedSources(h: Harness): string[] {
  return $$<HTMLInputElement>(h.root, '#jobs-sources input[type="checkbox"]')
    .filter((b) => b.checked)
    .map((b) => h.root.querySelector(`label[for="${b.id}"]`)!.textContent!);
}
/** Keeps exactly these titles checked (adding the missing ones). */
function onlyTitles(h: Harness, titles: string[]): void {
  for (const b of titleBoxes(h)) check(b, false);
  for (const t of titles) {
    type($(h.root, '#jobs-title-new'), t);
    $<HTMLButtonElement>(h.root, '#jobs-title-add').click();
  }
}
function onlySources(h: Harness, labels: string[]): void {
  for (const b of $$<HTMLInputElement>(h.root, '#jobs-sources input[type="checkbox"]')) check(b, false);
  for (const l of labels) check(sourceBox(h, l), true);
}
function launch(h: Harness): void {
  $<HTMLButtonElement>(h.root, '#jobs-launch').click();
}
function savedProfile(): SearchProfile {
  return JSON.parse(window.localStorage.getItem(PROFILE_KEY)!) as SearchProfile;
}

function L(i: number, over: Partial<Listing> = {}): Listing {
  return {
    id: `l${i}`,
    sourceId: 'indeed',
    title: `Offre ${i}`,
    contract: 'freelance',
    remote: 'full',
    description: 'desc',
    lang: 'fr',
    ...over,
  };
}
function S(l: Listing, score: number): ScoredListing {
  return { listing: l, rule: { score, decision: 'consider', parts: { fit: 3, remote: 3, rate: 3 }, reasons: [] } };
}

/** A runSearch fake that asks for each paste source and records what it got. */
function pastingRun(ids: string[], got: (string | null)[], result: SearchResult = EMPTY): RunSearchFn {
  return async (deps, _input, emit, signal) => {
    for (const id of ids) {
      emit({ type: 'links_waiting', sourceId: id });
      got.push(await deps.askPaste(id, signal));
    }
    return result;
  };
}

beforeEach(() => {
  setLang('fr');
  window.localStorage.clear();
});

afterEach(() => {
  current?.app.destroy();
  current?.root.remove();
  current = undefined;
  setSourceLabelResolver(undefined);
});

describe('the "Trouver des missions" tab', () => {
  it('is a third tab; opening it checks the engine once and says so, never as an error', async () => {
    const h = mount({ engine: { sources: [{ id: 'free-work', label: 'Free-Work' }] } });
    expect(h.detectEngine).not.toHaveBeenCalled();
    expect($(h.root, '#tab-jobs').textContent).toBe('Trouver des missions');
    await openJobs(h);
    expect(h.detectEngine).toHaveBeenCalledTimes(1);
    const status = $(h.root, '#engine-status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toBe('Moteur local détecté : Free-Work');
    $<HTMLButtonElement>(h.root, '#tab-analyze').click();
    await openJobs(h);
    expect(h.detectEngine).toHaveBeenCalledTimes(1);
  });

  it('engine absent, or detection failing: the fallback line, no error', async () => {
    for (const engine of [undefined, 'reject' as const]) {
      const h = mount({ engine });
      await openJobs(h);
      expect($(h.root, '#engine-status').textContent).toBe('Moteur local non détecté : recherche par liens et collage');
      expect(h.root.querySelector('#jobs-error')!.textContent).toBe('');
      h.app.destroy();
      h.root.remove();
    }
  });

  it('Continue without a CV shows the analysis tab message and stays; with a CV it opens screen 2 and starts nothing', async () => {
    const h = mount();
    await openJobs(h);
    $<HTMLButtonElement>(h.root, '#jobs-continue').click();
    await flush();
    expect($(h.root, '#jobs-error').textContent).toBe('Ajoutez votre CV : déposez un fichier PDF ou Word, ou collez son texte.');
    expect(document.activeElement?.id).toBe('jcv-text');
    expect(h.root.querySelector('#jobs-launch')).toBeNull();
    type($(h.root, '#jcv-text'), CV_TEXT);
    $<HTMLButtonElement>(h.root, '#jobs-continue').click();
    await flush();
    expect(document.activeElement).toBe($(h.root, '#jobs-titles-heading'));
    expect(h.runSearch).not.toHaveBeenCalled();
    expect(h.mountSearchScene).not.toHaveBeenCalled();
  });

  it('the CV pasted in one tab is the CV of the other (shared state)', async () => {
    const h = mount();
    await openJobs(h);
    type($(h.root, '#jcv-text'), CV_TEXT);
    $<HTMLButtonElement>(h.root, '#tab-analyze').click();
    expect($<HTMLTextAreaElement>(h.root, '#cv-text').value).toBe(CV_TEXT);
  });

  it('the key panel is shared: a key typed in the jobs tab is the analysis key', async () => {
    const h = mount();
    await openJobs(h);
    expect($$(h.root, '#api-key')).toHaveLength(1);
    expect($(h.root, '#panel-jobs').contains($(h.root, '#api-key'))).toBe(true);
    type($(h.root, '#api-key'), 'sk-test');
    $<HTMLButtonElement>(h.root, '#tab-analyze').click();
    expect($(h.root, '#analyze-form').contains($(h.root, '#api-key'))).toBe(true);
    expect($<HTMLInputElement>(h.root, '#api-key').value).toBe('sk-test');
  });

  it('arrow keys cycle through the three tabs', async () => {
    const h = mount();
    const list = $(h.root, '[role="tablist"]');
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    await flush();
    expect($(h.root, '#tab-jobs').getAttribute('aria-selected')).toBe('true');
    expect($(h.root, '#panel-jobs').hidden).toBe(false);
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect($(h.root, '#tab-analyze').getAttribute('aria-selected')).toBe('true');
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect($(h.root, '#tab-jobs').getAttribute('aria-selected')).toBe('true');
  });
});

describe('screen 2: titles and settings', () => {
  it('titles are the profile titles ∪ local suggestions, all preselected', async () => {
    const h = mount();
    await toTitles(h);
    expect(titleTexts(h)).toEqual(['Développeur Android', 'Tech Lead Android', 'Android Automotive', 'Développeur Python', 'Ingénieur DevOps']);
    expect(checkedTitles(h)).toEqual(titleTexts(h));
  });

  it('only the confirm button starts a search: other buttons, Enter in fields and changes start nothing', async () => {
    const h = mount();
    await toTitles(h);
    for (const b of $$<HTMLButtonElement>(h.root, '#main button')) {
      if (b.id === 'jobs-launch' || b.id === 'jobs-back' || b.classList.contains('jobs-title-remove')) continue;
      b.click();
    }
    for (const i of $$<HTMLInputElement>(h.root, '#main input')) {
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    }
    choose($(h.root, '#jobs-contract'), 'cdi');
    await flush();
    expect(h.runSearch).not.toHaveBeenCalled();
    expect(h.root.querySelector('#jobs-launch')).not.toBeNull();
    launch(h);
    await flush();
    expect(h.runSearch).toHaveBeenCalledTimes(1);
  });

  it('a second launch click while the search runs is ignored', async () => {
    let release!: () => void;
    const h = mount({ run: () => new Promise((r) => (release = () => r(EMPTY))) });
    await toTitles(h);
    const btn = $<HTMLButtonElement>(h.root, '#jobs-launch');
    btn.click();
    btn.click();
    await flush();
    expect(h.runSearch).toHaveBeenCalledTimes(1);
    release();
    await flush();
  });

  it('adding a title: trimmed, cut at 60 characters, refused when a case-insensitive duplicate or beyond 10', async () => {
    const h = mount();
    await toTitles(h);
    const add = (v: string) => {
      type($(h.root, '#jobs-title-new'), v);
      $<HTMLButtonElement>(h.root, '#jobs-title-add').click();
    };
    expect($<HTMLInputElement>(h.root, '#jobs-title-new').maxLength).toBe(60);
    add('  Kotlin Lead  ');
    expect(titleTexts(h).at(-1)).toBe('Kotlin Lead');
    expect(checkedTitles(h)).toContain('Kotlin Lead');
    expect($<HTMLInputElement>(h.root, '#jobs-title-new').value).toBe('');
    add('développeur android');
    expect($(h.root, '#jobs-titles-msg').textContent).toBe('Cet intitulé est déjà dans la liste.');
    expect(titleTexts(h)).toHaveLength(6);
    add('   ');
    expect($(h.root, '#jobs-titles-msg').textContent).toBe('Saisissez un intitulé avant de l’ajouter.');
    add('x'.repeat(70));
    expect(titleTexts(h).at(-1)).toBe('x'.repeat(60));
    add('A3');
    add('A4');
    add('A5');
    expect(titleTexts(h)).toHaveLength(10);
    add('A6');
    expect($(h.root, '#jobs-titles-msg').textContent).toBe('10 intitulés au plus : retirez-en un avant d’en ajouter.');
    expect(titleTexts(h)).toHaveLength(10);
    // Removing one frees a place.
    $<HTMLButtonElement>(h.root, '.jobs-title-remove').click();
    expect(titleTexts(h)).toHaveLength(9);
    expect(titleTexts(h)[0]).toBe('Tech Lead Android');
    add('A6');
    expect(titleTexts(h)).toHaveLength(10);
  });

  it('a hostile title typed by the user stays text', async () => {
    const h = mount();
    await toTitles(h);
    type($(h.root, '#jobs-title-new'), '<img src=x onerror=alert(1)>');
    $<HTMLButtonElement>(h.root, '#jobs-title-add').click();
    expect(document.querySelectorAll('img')).toHaveLength(0);
    expect(titleTexts(h).at(-1)).toBe('<img src=x onerror=alert(1)>');
  });

  it.each([
    ['strict', { full: 5, occasional: 4.5, days1to2: 2, partialUnknown: 1.5, days3: 1, days4plus: 1 }],
    ['default', { full: 5, occasional: 4.5, days1to2: 4, partialUnknown: 3.5, days3: 3, days4plus: 1 }],
    ['indifferent', { full: 5, occasional: 5, days1to2: 5, partialUnknown: 5, days3: 5, days4plus: 5 }],
  ])('remote preset %s sets the scale exactly (saved and given to the search)', async (preset, scale) => {
    const h = mount();
    await toTitles(h);
    expect($<HTMLSelectElement>(h.root, '#jobs-remote').value).toBe('default');
    choose($(h.root, '#jobs-remote'), preset);
    launch(h);
    await flush();
    expect(savedProfile().remoteScale).toEqual(scale);
    expect((h.runSearch.mock.calls[0]![1] as SearchInput).profile.remoteScale).toEqual(scale);
  });

  it('contract and minimum rate are saved exactly by the confirmation; the zone keeps its default', async () => {
    const h = mount();
    await toTitles(h);
    expect(window.localStorage.getItem(PROFILE_KEY)).toBeNull(); // arriving saves nothing
    choose($(h.root, '#jobs-contract'), 'cdi');
    type($(h.root, '#jobs-rate'), '550');
    expect(window.localStorage.getItem(PROFILE_KEY)).toBeNull();
    launch(h);
    await flush();
    const p = savedProfile();
    expect(p.contract).toBe('cdi');
    expect(p.minDailyRate).toBe(550);
    expect(p.zone).toBe('France');
    const input = h.runSearch.mock.calls[0]![1] as SearchInput;
    expect(input.profile.contract).toBe('cdi');
    expect(input.profile.minDailyRate).toBe(550);
    expect(input.cvText).toBe(CV_TEXT);
  });

  it('an out-of-range or empty rate is clamped, never NaN', async () => {
    const h = mount();
    await toTitles(h);
    type($(h.root, '#jobs-rate'), '99999');
    type($(h.root, '#jobs-rate'), '');
    type($(h.root, '#jobs-rate'), 'abc');
    launch(h);
    await flush();
    expect(savedProfile().minDailyRate).toBe(10000);
    expect((h.runSearch.mock.calls[0]![1] as SearchInput).profile.minDailyRate).toBe(10000);
  });

  it('sources: freelance ones checked by default, kind shown; engine wording only when the engine offers it', async () => {
    const h = mount();
    await toTitles(h);
    expect(checkedSources(h)).toEqual(DEFAULT_SOURCES.filter((s) => s.freelance).map((s) => s.label));
    const kind = (label: string) => sourceBox(h, label).closest('.check')!.querySelector('.hint')!.textContent;
    expect(kind('Free-Work')).toBe('lien + collage');
    expect(kind('APEC')).toBe('lien + collage');

    h.app.destroy();
    h.root.remove();
    const e = mount({ engine: { sources: [{ id: 'free-work', label: 'Free-Work' }] } });
    await toTitles(e);
    const kindE = (label: string) => sourceBox(e, label).closest('.check')!.querySelector('.hint')!.textContent;
    expect(kindE('Free-Work')).toBe('lecture automatique si le moteur local est lancé');
    expect(kindE('Indeed')).toBe('lien + collage');
  });

  it('the saved source choice is restored', async () => {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify({ sourceIds: ['apec', 'indeed'] }));
    const h = mount();
    await toTitles(h);
    expect(checkedSources(h)).toEqual(['APEC', 'Indeed']);
  });

  it.each([
    ['http://jobs.example.com/q={mots}', 'L’adresse doit commencer par https:// (une adresse http:// n’est pas acceptée).'],
    ['javascript:alert(1)//{mots}', 'Adresse refusée : seule l’adresse https:// d’un site public est acceptée (pas d’autre protocole, d’adresse locale, d’adresse IP ni d’identifiants).'],
    ['https://192.168.1.10/search?q={mots}', 'Adresse refusée : seule l’adresse https:// d’un site public est acceptée (pas d’autre protocole, d’adresse locale, d’adresse IP ni d’identifiants).'],
    ['https://intranet/search?q={mots}', 'Adresse refusée : seule l’adresse https:// d’un site public est acceptée (pas d’autre protocole, d’adresse locale, d’adresse IP ni d’identifiants).'],
    ['https://jobs.example.com/search', 'L’adresse doit contenir {mots} à l’endroit des mots-clés.'],
  ])('a refused custom site (%s) shows its reason and persists nothing', async (url, msg) => {
    const h = mount();
    await toTitles(h);
    const before = $$(h.root, '#jobs-sources input[type="checkbox"]').length;
    type($(h.root, '#jobs-site-label'), 'Mon site');
    type($(h.root, '#jobs-site-url'), url);
    $<HTMLButtonElement>(h.root, '#jobs-site-add').click();
    expect($(h.root, '#jobs-site-msg').textContent).toBe(msg);
    expect(window.localStorage.getItem(CUSTOM_SOURCES_KEY)).toBeNull();
    expect($$(h.root, '#jobs-sources input[type="checkbox"]')).toHaveLength(before);
    expect(document.querySelectorAll('a[href^="javascript"]')).toHaveLength(0);
  });

  it('a custom site without a name is refused with its reason', async () => {
    const h = mount();
    await toTitles(h);
    type($(h.root, '#jobs-site-url'), 'https://jobs.example.com/?q={mots}');
    $<HTMLButtonElement>(h.root, '#jobs-site-add').click();
    expect($(h.root, '#jobs-site-msg').textContent).toBe('Donnez un nom au site.');
    expect(window.localStorage.getItem(CUSTOM_SOURCES_KEY)).toBeNull();
  });

  it('a valid custom site is persisted, appears checked as a link source, and a duplicate is refused', async () => {
    const h = mount();
    await toTitles(h);
    type($(h.root, '#jobs-site-label'), 'Mon site');
    type($(h.root, '#jobs-site-url'), 'https://jobs.example.com/search?q={mots}');
    $<HTMLButtonElement>(h.root, '#jobs-site-add').click();
    const stored = JSON.parse(window.localStorage.getItem(CUSTOM_SOURCES_KEY)!) as { label: string; urlTemplate: string }[];
    expect(stored.map((s) => [s.label, s.urlTemplate])).toEqual([['Mon site', 'https://jobs.example.com/search?q={mots}']]);
    expect(sourceBox(h, 'Mon site').checked).toBe(true);
    expect(sourceBox(h, 'Mon site').closest('.check')!.querySelector('.hint')!.textContent).toBe('lien + collage');
    expect($<HTMLInputElement>(h.root, '#jobs-site-label').value).toBe('');
    type($(h.root, '#jobs-site-label'), 'Mon site');
    type($(h.root, '#jobs-site-url'), 'https://jobs.example.com/search?q={mots}');
    $<HTMLButtonElement>(h.root, '#jobs-site-add').click();
    expect($(h.root, '#jobs-site-msg').textContent).toBe('Ce site est déjà dans la liste.');
    expect((JSON.parse(window.localStorage.getItem(CUSTOM_SOURCES_KEY)!) as unknown[]).length).toBe(1);
  });

  it('no title or no source checked: the launch is refused with a message', async () => {
    const h = mount();
    await toTitles(h);
    for (const b of titleBoxes(h)) check(b, false);
    launch(h);
    await flush();
    expect($(h.root, '#jobs-launch-msg').textContent).toBe('Cochez au moins un intitulé.');
    check(titleBoxes(h)[0]!, true);
    for (const b of $$<HTMLInputElement>(h.root, '#jobs-sources input[type="checkbox"]')) check(b, false);
    launch(h);
    await flush();
    expect($(h.root, '#jobs-launch-msg').textContent).toBe('Cochez au moins une source.');
    expect(h.runSearch).not.toHaveBeenCalled();
  });

  it('cost line: free without a key; the exact estimate with one', async () => {
    const h = mount();
    await toTitles(h);
    expect($(h.root, '#jobs-cost').textContent).toBe('Gratuit : règles locales seulement, sans clé.');
    h.app.destroy();
    h.root.remove();

    const k = mount();
    await toTitles(k, 'sk-test');
    onlySources(k, ['Indeed', 'APEC']);
    const r = estimateSearchCostRangeEur(k.client, { pasteSources: 2, listings: 0, reports: 10, cvChars: CV_TEXT.length });
    expect(r.max).toBeGreaterThan(r.typical);
    expect($(k.root, '#jobs-cost').textContent).toBe(
      `Coût estimé : environ ${formatEur(r.typical, 'fr')}, jusqu’à ${formatEur(r.max, 'fr')} au maximum pour cette recherche (lecture des collages et rapports des meilleures offres), facturé sur votre compte Anthropic (estimation, pas un devis).`,
    );
  });

  it('"Affiner avec l’IA" only with a key; it adds the model titles, and a failure is a message that blocks nothing', async () => {
    const h = mount();
    await toTitles(h);
    expect(h.root.querySelector('#jobs-refine')).toBeNull();
    h.app.destroy();
    h.root.remove();

    let reply: () => Promise<string> = async () => '{"titles":["Kotlin Lead","développeur python"]}';
    const k = mount({ client: fakeClient(() => reply()) });
    await toTitles(k, 'sk-test');
    $<HTMLButtonElement>(k.root, '#jobs-refine').click();
    await flush();
    expect(titleTexts(k).at(-1)).toBe('Kotlin Lead');
    expect(checkedTitles(k)).toContain('Kotlin Lead');
    expect(titleTexts(k).filter((t) => t.toLowerCase() === 'développeur python')).toHaveLength(1);
    reply = async () => {
      throw new Error('network');
    };
    $<HTMLButtonElement>(k.root, '#jobs-refine').click();
    await flush();
    expect($(k.root, '#jobs-titles-msg').textContent).toBe('L’IA n’a pas pu proposer d’intitulés : les propositions ci-dessus restent utilisables.');
    expect($<HTMLButtonElement>(k.root, '#jobs-launch').disabled).toBe(false);
    expect(k.runSearch).not.toHaveBeenCalled();
  });

  it('Back returns to the jobs tab of the input screen', async () => {
    const h = mount();
    await toTitles(h);
    $<HTMLButtonElement>(h.root, '#jobs-back').click();
    expect($(h.root, '#tab-jobs').getAttribute('aria-selected')).toBe('true');
    expect($<HTMLTextAreaElement>(h.root, '#jcv-text').value).toBe(CV_TEXT);
  });

  it('a language switch on screen 2 keeps every choice and drafts', async () => {
    const h = mount();
    await toTitles(h);
    check(titleBoxes(h)[1]!, false);
    type($(h.root, '#jobs-title-new'), 'Kotlin Lead');
    $<HTMLButtonElement>(h.root, '#jobs-title-add').click();
    type($(h.root, '#jobs-title-new'), 'brouillon');
    choose($(h.root, '#jobs-contract'), 'any');
    choose($(h.root, '#jobs-remote'), 'strict');
    type($(h.root, '#jobs-rate'), '620');
    onlySources(h, ['APEC', 'Upwork']);
    type($(h.root, '#jobs-site-url'), 'https://draft.example.com/?q={mots}');
    const titles = checkedTitles(h);
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($(h.root, '#jobs-launch').textContent).toBe('Confirm and start the search');
    expect(checkedTitles(h)).toEqual(titles);
    expect(titles).not.toContain('Tech Lead Android');
    expect($<HTMLInputElement>(h.root, '#jobs-title-new').value).toBe('brouillon');
    expect($<HTMLSelectElement>(h.root, '#jobs-contract').value).toBe('any');
    expect($<HTMLSelectElement>(h.root, '#jobs-remote').value).toBe('strict');
    expect($<HTMLInputElement>(h.root, '#jobs-rate').value).toBe('620');
    expect(checkedSources(h)).toEqual(['APEC', 'Upwork']);
    expect($<HTMLInputElement>(h.root, '#jobs-site-url').value).toBe('https://draft.example.com/?q={mots}');
    expect(h.runSearch).not.toHaveBeenCalled();
  });
});

describe('screen 3: the animated search and the paste panel', () => {
  it('passes the app wiring to runSearch: catalogue, minStepMs 600, no engine when absent, the same signal', async () => {
    const h = mount();
    await toTitles(h);
    launch(h);
    await flush();
    const [deps, , , signal] = h.runSearch.mock.calls[0]! as [OrchestratorDeps, SearchInput, unknown, AbortSignal];
    expect(deps.minStepMs).toBe(600);
    expect(deps.engine).toBeUndefined();
    expect(deps.client).toBeUndefined();
    expect(deps.lang).toBe('fr');
    expect(deps.catalogue.map((s) => s.id)).toEqual(DEFAULT_SOURCES.map((s) => s.id));
    expect(signal).toBeInstanceOf(AbortSignal);
  });

  it('with the engine, its sources and runEngineSearch are given to the orchestrator', async () => {
    const h = mount({ engine: { sources: [{ id: 'free-work', label: 'Free-Work' }] } });
    await toTitles(h);
    launch(h);
    await flush();
    const deps = h.runSearch.mock.calls[0]![0] as OrchestratorDeps;
    expect(deps.engine!.sources).toEqual([{ id: 'free-work', label: 'Free-Work' }]);
    expect(deps.engine!.run).toBe(h.runEngineSearch);
  });

  it('mounts the search scene and feeds it the orchestrator events in order', async () => {
    const events: SearchSceneEvent[] = [{ type: 'source_started', sourceId: 'free-work' }, { type: 'scoring_started' }, { type: 'done' }];
    const h = mount({
      run: async (_d, _i, emit) => {
        for (const e of events) emit(e);
        return EMPTY;
      },
    });
    await toTitles(h);
    launch(h);
    await flush();
    expect(h.mountSearchScene).toHaveBeenCalledTimes(1);
    expect(h.searchScene.handle.mock.calls.map((c) => c[0])).toEqual(events);
  });

  it('the heading of screen 3 takes the focus on arrival', async () => {
    const h = mount({ run: () => new Promise(() => {}) });
    await toTitles(h);
    launch(h);
    await flush();
    expect(document.activeElement).toBe($(h.root, '#jobs-search-heading'));
  });

  it('the paste panel opens the search link with rel="noopener noreferrer" and the encoded hostile keyword', async () => {
    const h = mount({
      run: async (deps, _i, emit, signal) => {
        emit({ type: 'links_waiting', sourceId: 'indeed' });
        await deps.askPaste('indeed', signal);
        return EMPTY;
      },
    });
    await toTitles(h);
    onlyTitles(h, ['a&b#c']);
    onlySources(h, ['Indeed']);
    launch(h);
    await flush();
    const link = $<HTMLAnchorElement>(h.root, '#paste-link');
    expect(link.getAttribute('href')).toBe('https://fr.indeed.com/jobs?q=a%26b%23c');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.textContent).toBe('Ouvrir la recherche Indeed');
  });

  it('a source without a search address opens its home page with the instruction', async () => {
    const h = mount({
      run: async (deps, _i, _e, signal) => {
        await deps.askPaste('comet', signal);
        return EMPTY;
      },
    });
    await toTitles(h);
    launch(h);
    await flush();
    const link = $<HTMLAnchorElement>(h.root, '#paste-link');
    expect(link.getAttribute('href')).toBe('https://www.comet.co/');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.textContent).toBe('Ouvrir Comet');
    expect($(h.root, '#paste-hint').textContent).toBe(
      'Ouvrez le site et trouvez une annonce. Sans clé, une seule annonce est lue par collage : copiez son texte et collez-le ici.',
    );
  });

  it('paste hints: without a key one listing per paste (exact), with a key a results page (exact), both kinds of source', async () => {
    const run: RunSearchFn = async (deps, _i, _e, signal) => {
      await deps.askPaste('indeed', signal);
      await deps.askPaste('comet', signal);
      return EMPTY;
    };
    const cases: [string, string, string][] = [
      [
        '',
        'La recherche s’ouvre dans un nouvel onglet. Sans clé, une seule annonce est lue par collage : ouvrez une annonce, copiez son texte et collez-le ici.',
        'Ouvrez le site et trouvez une annonce. Sans clé, une seule annonce est lue par collage : copiez son texte et collez-le ici.',
      ],
      [
        'sk-test',
        'La recherche s’ouvre dans un nouvel onglet. Sélectionnez la page de résultats, copiez-la et collez-la ici.',
        'Ouvrez le site et lancez votre recherche, puis collez les résultats.',
      ],
    ];
    for (const [key, searchHint, homeHint] of cases) {
      const h = mount({ run });
      await toTitles(h, key);
      launch(h);
      await flush();
      expect($(h.root, '#paste-hint').textContent).toBe(searchHint);
      $<HTMLButtonElement>(h.root, '#paste-skip').click();
      await flush();
      expect($(h.root, '#paste-hint').textContent).toBe(homeHint);
      h.app.destroy();
      h.root.remove();
    }
  });

  it('"Passer cette source" resolves null, "Analyser" resolves the text; one panel at a time; blank Analyser is refused', async () => {
    const got: (string | null)[] = [];
    const h = mount({ run: pastingRun(['indeed', 'apec'], got) });
    await toTitles(h);
    launch(h);
    await flush();
    expect($$(h.root, '#paste-text')).toHaveLength(1);
    expect($<HTMLTextAreaElement>(h.root, '#paste-text').maxLength).toBe(60000);
    $<HTMLButtonElement>(h.root, '#paste-skip').click();
    await flush();
    expect(got).toEqual([null]);
    expect($(h.root, '#paste-link').textContent).toBe('Ouvrir la recherche APEC');
    expect($$(h.root, '#paste-text')).toHaveLength(1);
    type($(h.root, '#paste-text'), '   ');
    $<HTMLButtonElement>(h.root, '#paste-analyze').click();
    await flush();
    expect(got).toEqual([null]);
    expect($(h.root, '#paste-msg').textContent).toBe('Collez d’abord les résultats, ou passez cette source.');
    type($(h.root, '#paste-text'), 'Résultats <script>alert(1)</script>');
    expect($(h.root, '#paste-count').textContent!.startsWith('35 ')).toBe(true);
    const scripts = document.querySelectorAll('script').length;
    $<HTMLButtonElement>(h.root, '#paste-analyze').click();
    await flush();
    expect(got).toEqual([null, 'Résultats <script>alert(1)</script>']);
    expect(document.querySelectorAll('script').length).toBe(scripts);
    expect(h.root.querySelector('#paste-text')).toBeNull();
  });

  it('Cancel mid-search aborts the signal of runSearch and askPaste, settles the paste, and returns to screen 2 with choices kept', async () => {
    let runSignal!: AbortSignal;
    let pasteSignal!: AbortSignal;
    let pasted: Promise<string | null> | undefined;
    const h = mount({
      run: (deps, _i, _e, signal) => {
        runSignal = signal;
        return new Promise((_res, rej) => {
          pasteSignal = signal;
          pasted = deps.askPaste('indeed', pasteSignal);
          signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
        });
      },
    });
    await toTitles(h);
    choose($(h.root, '#jobs-contract'), 'cdi');
    onlySources(h, ['Indeed', 'APEC']);
    launch(h);
    await flush();
    expect(h.root.querySelector('#paste-text')).not.toBeNull();
    const cancel = $<HTMLButtonElement>(h.root, '#jobs-cancel');
    expect(cancel.hidden).toBe(false);
    expect(cancel.disabled).toBe(false);
    cancel.click();
    await flush();
    expect(runSignal.aborted).toBe(true);
    expect(pasteSignal.aborted).toBe(true);
    await expect(pasted).resolves.toBeNull();
    expect(h.searchScene.destroy).toHaveBeenCalled();
    expect($<HTMLSelectElement>(h.root, '#jobs-contract').value).toBe('cdi');
    expect(checkedSources(h)).toEqual(['APEC', 'Indeed']);
    expect(document.activeElement).toBe($(h.root, '#jobs-titles-heading'));
  });

  it('askPaste honours its own signal: an abort settles the pending paste with null and removes the panel', async () => {
    const outcomes: (string | null)[] = [];
    let panelSeen = false;
    const h = mount({
      run: async (deps) => {
        const c = new AbortController();
        const p = deps.askPaste('indeed', c.signal);
        panelSeen = document.querySelector('#paste-panel') !== null;
        c.abort();
        outcomes.push(await p);
        const done = new AbortController();
        done.abort();
        outcomes.push(await deps.askPaste('apec', done.signal));
        return new Promise(() => {}); // stays on screen 3
      },
    });
    await toTitles(h);
    launch(h);
    await flush();
    expect(panelSeen).toBe(true);
    expect(outcomes).toEqual([null, null]);
    expect(h.root.querySelector('#paste-panel')).toBeNull();
  });

  it('the label resolver is set during the search and cleared after success, after an abort, and on destroy', async () => {
    const seen: string[] = [];
    let customId = '';
    const makeRun = (mode: 'ok' | 'hang'): RunSearchFn => (deps, _i, _e, signal) => {
      customId = deps.catalogue.find((s) => s.label === 'Mon site')!.id;
      seen.push(sourceLabel(customId));
      if (mode === 'ok') return Promise.resolve(EMPTY);
      return new Promise((_r, rej) => signal.addEventListener('abort', () => rej(new DOMException('a', 'AbortError'))));
    };
    window.localStorage.setItem(CUSTOM_SOURCES_KEY, JSON.stringify([{ label: 'Mon site', urlTemplate: 'https://jobs.example.com/?q={mots}' }]));

    let mode: 'ok' | 'hang' = 'ok';
    const h = mount({ run: (...a) => makeRun(mode)(...a) });
    await toTitles(h);
    launch(h);
    await flush();
    expect(seen).toEqual(['Mon site']);
    expect(sourceLabel(customId)).toBe(customId); // success

    mode = 'hang';
    $<HTMLButtonElement>(h.root, '#jobs-restart').click();
    launch(h);
    await flush();
    expect(sourceLabel(customId)).toBe('Mon site');
    $<HTMLButtonElement>(h.root, '#jobs-cancel').click();
    await flush();
    expect(sourceLabel(customId)).toBe(customId); // abort

    launch(h);
    await flush();
    expect(sourceLabel(customId)).toBe('Mon site');
    h.app.destroy();
    expect(sourceLabel(customId)).toBe(customId); // destroy
  });

  it('R12: a successful search is NOT saved (no cvpanel.search.runs), summarised, and "Voir les offres" lists the hostile titles as text, sorted', async () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const result: SearchResult = {
      listings: [S(L(1, { title: hostile }), 4.2), S(L(2, { title: 'Tech Lead Android' }), 3.1)],
      sourceErrors: [],
      pasteSkipped: [],
      reportErrors: [],
    };
    const h = mount({ run: async () => result });
    await toTitles(h);
    launch(h);
    await flush();
    expect(window.localStorage.getItem(RUNS_KEY)).toBeNull();
    // Only settings are written by a whole search: the profile (and no run, no listing).
    expect(Object.keys(window.localStorage).sort()).toEqual([PROFILE_KEY]);
    expect($(h.root, '#jobs-summary-msg').textContent).toBe('Recherche terminée : 2 offre(s) retenue(s).');
    $<HTMLButtonElement>(h.root, '#jobs-see-offers').click();
    expect(document.querySelectorAll('img')).toHaveLength(0);
    expect($$(h.root, '#jobs-offers-list > li').map((li) => [li.querySelector('label')!.textContent, li.querySelector('.offer__score')!.textContent])).toEqual([
      [hostile, '4,2 / 5'],
      ['Tech Lead Android', '3,1 / 5'],
    ]);
    expect(document.activeElement).toBe($(h.root, '#jobs-offers-heading'));
  });

  it('a search that ends with only errors shows the honest wording, the search links, and a way back', async () => {
    const result: SearchResult = {
      listings: [],
      sourceErrors: [
        { sourceId: 'indeed', reason: 'blocked' },
        { sourceId: 'apec', reason: 'changed' },
        { sourceId: 'free-work', reason: 'timeout' },
        { sourceId: 'upwork', reason: 'parse_failed' },
      ],
      pasteSkipped: ['comet', 'lehibou'],
      reportErrors: [],
    };
    const h = mount({ run: async () => result });
    await toTitles(h);
    onlyTitles(h, ['Kotlin']);
    launch(h);
    await flush();
    const summary = $(h.root, '#jobs-summary');
    expect($(h.root, '#jobs-summary-msg').textContent).toBe('Recherche terminée : aucune offre retenue.');
    expect($$(summary, '.jobs-summary__errors li').map((li) => li.firstChild!.textContent)).toEqual([
      'Indeed : accès refusé par le site',
      'APEC : aucune annonce reconnue (aucun résultat ou page modifiée)',
      'Free-Work : le moteur n’a pas répondu à temps',
      'Upwork : lecture du collage impossible',
    ]);
    const links = $$<HTMLAnchorElement>(summary, 'a');
    expect(links.map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('rel'), a.getAttribute('target')])).toEqual([
      ['Ouvrir la recherche Indeed', 'https://fr.indeed.com/jobs?q=Kotlin', 'noopener noreferrer', '_blank'],
      ['Ouvrir la recherche APEC', 'https://www.apec.fr/candidat/recherche-emploi.html/emploi?q=Kotlin', 'noopener noreferrer', '_blank'],
    ]);
    expect($(h.root, '#jobs-skipped').textContent).toBe('Sources passées, rien n’a été lu : Comet, LeHibou');
    expect(summary.textContent).not.toMatch(/0 résultat/);
    expect(h.root.querySelector('#jobs-see-offers')).toBeNull();
    $<HTMLButtonElement>(h.root, '#jobs-restart').click();
    expect(h.root.querySelector('#jobs-launch')).not.toBeNull();
    expect(checkedTitles(h)).toEqual(['Kotlin']);
  });

  it('a search that fails (not an abort) resets the scene, says so, and offers a way back', async () => {
    const h = mount({
      run: async (_d, _i, emit) => {
        emit({ type: 'links_waiting', sourceId: 'indeed' });
        throw new Error('boom');
      },
    });
    await toTitles(h);
    launch(h);
    await flush();
    expect($(h.root, '#jobs-failed').textContent).toBe('La recherche s’est interrompue avant la fin.');
    expect(h.searchScene.destroy).toHaveBeenCalledTimes(1);
    expect(h.mountSearchScene).toHaveBeenCalledTimes(2); // a fresh, idle scene
    expect(h.root.querySelector('#jobs-restart')).not.toBeNull();
  });

  it('a language switch during the search keeps the paste panel and relabels it', async () => {
    const got: (string | null)[] = [];
    const h = mount({ run: pastingRun(['indeed'], got) });
    await toTitles(h);
    launch(h);
    await flush();
    type($(h.root, '#paste-text'), 'texte collé');
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($(h.root, '#paste-link').textContent).toBe('Open the Indeed search');
    expect($(h.root, '#jobs-cancel').textContent).toBe('Cancel');
    expect($<HTMLTextAreaElement>(h.root, '#paste-text').value).toBe('texte collé');
    expect(h.mountSearchScene).toHaveBeenCalledTimes(1);
    $<HTMLButtonElement>(h.root, '#paste-analyze').click();
    await flush();
    expect(got).toEqual(['texte collé']);
  });

  it('the history button is disabled during the search', async () => {
    let release!: () => void;
    const h = mount({ run: () => new Promise((r) => (release = () => r(EMPTY))) });
    await toTitles(h);
    launch(h);
    await flush();
    expect($<HTMLButtonElement>(h.root, '#history-link').disabled).toBe(true);
    release();
    await flush();
    expect($<HTMLButtonElement>(h.root, '#history-link').disabled).toBe(false);
  });
});

describe('fix round 1', () => {
  const customs = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ label: `Site ${i}`, urlTemplate: `https://s${i}.example.com/?q={mots}` }));

  it('I1: 28 checked sources (15 catalogue + 13 custom) all reach runSearch and the saved profile', async () => {
    window.localStorage.setItem(CUSTOM_SOURCES_KEY, JSON.stringify(customs(13)));
    const h = mount();
    await toTitles(h);
    for (const b of $$<HTMLInputElement>(h.root, '#jobs-sources input[type="checkbox"]')) check(b, true);
    expect(checkedSources(h)).toHaveLength(28);
    launch(h);
    await flush();
    const deps = h.runSearch.mock.calls[0]![0] as OrchestratorDeps;
    const sent = (h.runSearch.mock.calls[0]![1] as SearchInput).profile.sourceIds;
    expect(sent).toEqual(deps.catalogue.map((s) => s.id));
    expect(sent).toHaveLength(28);
    expect(new Set(sent).size).toBe(28);
    expect(savedProfile().sourceIds).toEqual(sent);
  });

  it('I1: the full 35 (15 + 20 custom) are kept', async () => {
    window.localStorage.setItem(CUSTOM_SOURCES_KEY, JSON.stringify(customs(20)));
    const h = mount();
    await toTitles(h);
    for (const b of $$<HTMLInputElement>(h.root, '#jobs-sources input[type="checkbox"]')) check(b, true);
    launch(h);
    await flush();
    expect((h.runSearch.mock.calls[0]![1] as SearchInput).profile.sourceIds).toHaveLength(35);
  });

  it('K1: screen 2 has no zone control (EN too); the stored zone is kept, saved and sent to the search untouched', async () => {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify({ zone: 'Lyon' }));
    const h = mount({ engine: { sources: [{ id: 'free-work', label: 'Free-Work' }] } });
    await toTitles(h);
    expect(h.root.querySelector('#jobs-zone')).toBeNull();
    expect($$(h.root, 'label').map((l) => l.textContent)).not.toContain('Zone');
    expect(h.root.textContent).not.toContain('Ville, région ou pays.');
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect(h.root.querySelector('#jobs-zone')).toBeNull();
    expect(h.root.textContent).not.toContain('City, region or country.');
    launch(h);
    await flush();
    expect(savedProfile().zone).toBe('Lyon');
    expect((h.runSearch.mock.calls[0]![1] as SearchInput).profile.zone).toBe('Lyon');
  });

  it('the sources hint says that with a key the pasted text goes to the Claude API and is billed (FR and EN)', async () => {
    const h = mount();
    await toTitles(h);
    const hint = () => $$(h.root, '.hint').map((e) => e.textContent).filter((x) => x?.includes('collage') || x?.includes('paste'));
    expect(hint()).toContain('Les sites en « lien + collage » s’ouvrent dans un nouvel onglet : vous collez les résultats, le site les lit (avec une clé, via l’API Claude, payant).');
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect(hint()).toContain('“Link + paste” sites open in a new tab: you paste the results, the site reads them (with a key, through the Claude API, billed).');
  });

  it('K1: without a stored profile the zone sent is the default "France"', async () => {
    const h = mount();
    await toTitles(h);
    launch(h);
    await flush();
    expect((h.runSearch.mock.calls[0]![1] as SearchInput).profile.zone).toBe('France');
  });

  it('I3: without a key the jobs tab shows the one-listing-per-paste note, not the ATS banner; with a key neither', async () => {
    const h = mount();
    await openJobs(h);
    const note = $(h.root, '#jobs-no-key');
    expect(note.textContent).toBe(
      'Sans clé : une seule annonce est lue par collage. Collez une annonce, ou ajoutez une clé pour lire une page de résultats.',
    );
    expect(note.hidden).toBe(false);
    expect($(h.root, '#no-key-banner').hidden).toBe(true);
    type($(h.root, '#api-key'), 'sk-test');
    expect(note.hidden).toBe(true);
    $<HTMLButtonElement>(h.root, '#tab-analyze').click();
    type($(h.root, '#api-key'), '');
    expect($(h.root, '#no-key-banner').hidden).toBe(false);
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    $<HTMLButtonElement>(h.root, '#tab-jobs').click();
    expect($(h.root, '#jobs-no-key').textContent).toBe(
      'Without a key: one listing is read per paste. Paste one listing, or add a key to read a results page.',
    );
    expect($(h.root, '#no-key-banner').hidden).toBe(true);
  });

  it('« Affiner avec l’IA » shows its estimated cost next to it', async () => {
    const h = mount();
    await toTitles(h, 'sk-test');
    const eur = estimateTitlesCostEur(h.client, CV_TEXT.length);
    expect(eur).toBeGreaterThan(0);
    expect($(h.root, '#jobs-refine-cost').textContent).toBe(`Coût estimé : jusqu’à ~${formatEur(eur, 'fr')} (un appel à l’API).`);
    expect($(h.root, '#jobs-refine').getAttribute('aria-describedby')).toBe('jobs-refine-cost');
  });

  it('History → Back after a search with offers returns to the offers; without offers to screen 2', async () => {
    const result: SearchResult = { ...EMPTY, listings: [S(L(1), 4)] };
    const h = mount({ run: async () => result });
    await toTitles(h);
    launch(h);
    await flush();
    $<HTMLButtonElement>(h.root, '#history-link').click();
    $<HTMLButtonElement>(h.root, '#history-back').click();
    expect(h.root.querySelector('#jobs-offers-heading')).not.toBeNull();
    h.app.destroy();
    h.root.remove();

    const none = mount();
    await toTitles(none);
    launch(none);
    await flush();
    $<HTMLButtonElement>(none.root, '#history-link').click();
    $<HTMLButtonElement>(none.root, '#history-back').click();
    expect(none.root.querySelector('#jobs-titles-heading')).not.toBeNull();
  });

  it('titles: a changed CV proposes titles from the new CV at the next Continuer; an unchanged CV keeps the choices', async () => {
    const h = mount();
    await toTitles(h);
    expect(titleTexts(h)).toEqual(['Développeur Android', 'Tech Lead Android', 'Android Automotive', ...suggestTitles(CV_TEXT, 'fr')]);
    check(titleBoxes(h)[0]!, false);
    $<HTMLButtonElement>(h.root, '#jobs-back').click();
    $<HTMLButtonElement>(h.root, '#jobs-continue').click();
    await flush();
    expect(checkedTitles(h)).not.toContain('Développeur Android'); // same CV: the choice is kept
    $<HTMLButtonElement>(h.root, '#jobs-back').click();
    const javaCv = 'John Roe\nExpérience\nDéveloppeur Java chez Acme 2015 - 2024\nCompétences : Java, Spring.';
    expect(suggestTitles(javaCv, 'fr')).toContain('Développeur Java');
    type($(h.root, '#jcv-text'), javaCv);
    $<HTMLButtonElement>(h.root, '#jobs-continue').click();
    await flush();
    const expected = ['Développeur Android', 'Tech Lead Android', 'Android Automotive', ...suggestTitles(javaCv, 'fr').filter((x) => !['Développeur Android', 'Tech Lead Android', 'Android Automotive'].includes(x))];
    expect(titleTexts(h)).toEqual(expected);
    expect(checkedTitles(h)).toEqual(expected);
    expect(titleTexts(h)).not.toContain('Développeur Python');
  });

  it('stale state: after a FAILED search, History → Back goes to screen 2, never to the previous search offers', async () => {
    let calls = 0;
    const h = mount({
      run: async () => {
        calls++;
        if (calls === 1) return { ...EMPTY, listings: [S(L(1, { title: 'Ancienne offre' }), 4)] };
        throw new Error('search failed');
      },
    });
    await toTitles(h);
    launch(h);
    await flush();
    $<HTMLButtonElement>(h.root, '#jobs-see-offers').click();
    check($$<HTMLInputElement>(h.root, '#jobs-offers-list input[type="checkbox"]')[0]!, true);
    $<HTMLButtonElement>(h.root, '#jobs-offers-criteria').click();
    launch(h);
    await flush();
    expect($(h.root, '#jobs-failed').textContent).toBe('La recherche s’est interrompue avant la fin.');
    $<HTMLButtonElement>(h.root, '#history-link').click();
    $<HTMLButtonElement>(h.root, '#history-back').click();
    expect(h.root.querySelector('#jobs-offers-heading')).toBeNull();
    expect(h.root.querySelector('#jobs-titles-heading')).not.toBeNull();
    expect(h.root.textContent).not.toContain('Ancienne offre');
  });

  it('« Ajouter un site » is a legend of its own fieldset', async () => {
    const h = mount();
    await toTitles(h);
    const set = $(h.root, '#jobs-site-label').closest('fieldset')!;
    expect(set.querySelector(':scope > legend')!.textContent).toBe('Ajouter un site');
  });

  it('paste panel labels are not kept after the panel: a language switch relabels only the live panel', async () => {
    const got: (string | null)[] = [];
    const h = mount({ run: pastingRun(['indeed', 'apec', 'upwork'], got) });
    await toTitles(h);
    launch(h);
    await flush();
    $<HTMLButtonElement>(h.root, '#paste-skip').click();
    await flush();
    $<HTMLButtonElement>(h.root, '#paste-skip').click();
    await flush();
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($(h.root, '#paste-title').textContent).toBe('Results from Upwork');
    expect($$(h.root, '#paste-panel')).toHaveLength(1);
  });

  it('Cancel then immediate re-launch: the old run’s late askPaste is ignored, its events dropped, the new resolver kept', async () => {
    window.localStorage.setItem(CUSTOM_SOURCES_KEY, JSON.stringify(customs(1)));
    let releaseOld!: () => void;
    const gate = new Promise<void>((r) => (releaseOld = r));
    const late: (string | null)[] = [];
    let calls = 0;
    const run: RunSearchFn = async (deps, _i, emit, signal) => {
      calls++;
      if (calls === 1) {
        await deps.askPaste('indeed', signal).catch(() => null);
        await gate; // the user has cancelled and re-launched meanwhile
        emit({ type: 'source_started', sourceId: 'old-run' });
        late.push(await deps.askPaste('apec', signal));
        return { ...EMPTY, listings: [S(L(9, { title: 'OLD' }), 5)] };
      }
      emit({ type: 'links_waiting', sourceId: 'upwork' });
      return deps.askPaste('upwork', signal).then(() => EMPTY);
    };
    const h = mount({ run });
    await toTitles(h);
    launch(h);
    await flush();
    $<HTMLButtonElement>(h.root, '#jobs-cancel').click();
    launch(h);
    await flush();
    const customId = (h.runSearch.mock.calls[1]![0] as OrchestratorDeps).catalogue.find((s) => s.label === 'Site 0')!.id;
    expect(sourceLabel(customId)).toBe('Site 0');
    type($(h.root, '#paste-text'), 'texte du nouveau run');
    releaseOld();
    await flush();
    expect(late).toEqual([null]);
    expect(h.searchScene.handle.mock.calls.map((c) => c[0])).not.toContainEqual({ type: 'source_started', sourceId: 'old-run' });
    expect(sourceLabel(customId)).toBe('Site 0'); // the old run's finally did not clear it
    expect(h.root.querySelector('#jobs-summary')).toBeNull();
    expect($(h.root, '#paste-title').textContent).toBe('Résultats de Upwork');
    expect($<HTMLTextAreaElement>(h.root, '#paste-text').value).toBe('texte du nouveau run');
    expect(window.localStorage.getItem(RUNS_KEY)).toBeNull();
  });
});
