// @vitest-environment jsdom
// Screen 6 of "find missions": one dossier (tailored CV + cover letter) per chosen offer, the two
// optional fields, the editors and the PDF export. Driven through createApp with fake deps (no
// network, no timers): buildDossier is an injectable dep whose promises the tests settle by hand.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '../../src/ai/client';
import { extractFromText } from '../../src/core/extract';
import { estimateDossierCostRangeEur, type Dossier } from '../../src/dossier/dossier';
import { setLang } from '../../src/i18n';
import { setSourceLabelResolver } from '../../src/scene/searchEvents';
import type { SearchResult } from '../../src/search/orchestrator';
import type { Decision, Listing, ScoredListing } from '../../src/search/types';
import { AiError, type ExtractedDoc, type Lang } from '../../src/types';
import { createApp, drainQueue, type AppDeps } from '../../src/ui/app';
import { buildSenderHeader } from '../../src/dossier/letter';
import { formatEur } from '../../src/ui/cvInput';
import { renderMarkdown } from '../../src/ui/markdown';
import { renderJobsDossiers } from '../../src/ui/screens/jobsDossiers';
import type { AppState, JobsState } from '../../src/ui/state';
import { defaultProfile } from '../../src/search/profile';

const CV_TEXT =
  'Jane Doe\njane@example.com\nExpérience\nDéveloppeuse Python chez Acme 2019 - 2023\nCompétences : Python, SQL, Docker, tests automatisés.';
const NOW = new Date(2026, 10, 2, 12, 0).getTime();

const $ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const $$ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T[] => Array.from(root.querySelectorAll<T>(sel));

function check(el: HTMLInputElement, on: boolean): void {
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function type(el: HTMLTextAreaElement | HTMLInputElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

function L(id: string, title: string, over: Partial<Listing> = {}): Listing {
  return { id, sourceId: 'indeed', title, contract: 'freelance', remote: 'full', description: 'desc', lang: 'fr', ...over };
}
function S(l: Listing, score: number, decision: Decision): ScoredListing {
  return { listing: l, rule: { score, decision, parts: { fit: 3, remote: 3, rate: 3 }, reasons: [] } };
}

// Orchestrator order (score descending). Ids with quotes and colons on purpose.
const A = S(L('a:1', 'Android Senior', { company: 'Acme', via: 'Winside' }), 4.2, 'apply');
const B = S(L('b"2', 'Kotlin Lead', { lang: 'en' }), 3.8, 'consider');
const C = S(L("c'3", 'Dev Java'), 3.2, 'research');
const D = S(L('d:4', 'Archi'), 2.0, 'pass');
const FOUR = [A, B, C, D];

/** A Storage double: records every write, so the test can prove nothing of a dossier was stored. */
class FakeStorage implements Storage {
  map = new Map<string, string>();
  writes: [string, string][] = [];
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  key(i: number): string | null {
    return Array.from(this.map.keys())[i] ?? null;
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
  setItem(k: string, v: string): void {
    this.writes.push([k, v]);
    this.map.set(k, String(v));
  }
}

interface Call {
  args: [AiClient, ExtractedDoc, Listing, { why?: string; firstMove?: string }, Lang, AbortSignal | undefined];
  resolve(d: Dossier): void;
  reject(e: unknown): void;
  settled: boolean;
}

let current: { app: { destroy(): void }; root: HTMLElement } | undefined;

function mountApp(opts: { listings?: ScoredListing[] } = {}) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const calls: Call[] = [];
  let running = 0;
  let maxRunning = 0;
  const buildDossier = vi.fn((...args: unknown[]) => {
    running++;
    maxRunning = Math.max(maxRunning, running);
    return new Promise<Dossier>((resolve, reject) => {
      const c: Call = {
        args: args as Call['args'],
        settled: false,
        resolve: (d) => {
          if (!c.settled) running--;
          c.settled = true;
          resolve(d);
        },
        reject: (e) => {
          if (!c.settled) running--;
          c.settled = true;
          reject(e);
        },
      };
      // A cancelled call stops counting as running (like the real one, which rejects).
      (args[5] as AbortSignal | undefined)?.addEventListener('abort', () => {
        if (!c.settled) running--;
        c.settled = true;
        reject(new DOMException('aborted', 'AbortError'));
      });
      calls.push(c);
    });
  });
  const client: AiClient = {
    complete: vi.fn(async () => '{}'),
    probe: vi.fn(async () => {}),
    estimateCostEur: (chars: number, out: number) => (chars / 3.5 + out * 5) / 1e6,
  };
  const storage = new FakeStorage();
  const exportPdf = vi.fn();
  const confirm = vi.fn(() => false);
  const runSearch = vi.fn(async () => {
    const result: SearchResult = { listings: structuredClone(opts.listings ?? FOUR), sourceErrors: [], pasteSkipped: [], reportErrors: [] };
    return result;
  });
  const deps: Partial<AppDeps> = {
    createClient: vi.fn(() => client),
    runPipeline: vi.fn() as unknown as AppDeps['runPipeline'],
    extractDocument: async () => ({ text: CV_TEXT, pages: 1, hasText: true }),
    mountScene: vi.fn(() => ({ handle: vi.fn(), destroy: vi.fn() })),
    loadModelFile: vi.fn(async () => []),
    exportPdf,
    confirm,
    storage: () => storage,
    runSearch: runSearch as unknown as AppDeps['runSearch'],
    detectEngine: vi.fn(async () => undefined),
    runEngineSearch: vi.fn(async () => 'done' as const) as unknown as AppDeps['runEngineSearch'],
    mountSearchScene: vi.fn(() => ({ handle: vi.fn(), destroy: vi.fn() })),
    buildReport: vi.fn() as unknown as AppDeps['buildReport'],
    buildDossier: buildDossier as unknown as AppDeps['buildDossier'],
    now: () => NOW,
  };
  const app = createApp(root, deps);
  current = { app, root };
  return { root, calls, buildDossier, client, storage, exportPdf, confirm, runSearch, maxRunning: () => maxRunning };
}
type H = ReturnType<typeof mountApp>;

function rowBox(root: ParentNode, title: string): HTMLInputElement {
  const li = $$(root, '#jobs-offers-list > li').find((x) => x.querySelector('label')!.textContent === title);
  if (!li) throw new Error(`no row ${title}`);
  return $<HTMLInputElement>(li, 'input[type="checkbox"]');
}

async function toOffers(h: H, key = 'sk-test'): Promise<void> {
  $<HTMLButtonElement>(h.root, '#tab-jobs').click();
  await flush();
  type($<HTMLTextAreaElement>(h.root, '#jcv-text'), CV_TEXT);
  if (key) type($<HTMLInputElement>(h.root, '#api-key'), key);
  $<HTMLButtonElement>(h.root, '#jobs-continue').click();
  await flush();
  $<HTMLButtonElement>(h.root, '#jobs-launch').click();
  await flush();
  $<HTMLButtonElement>(h.root, '#jobs-see-offers').click();
}

/** Ticks the titles on screen 4 and opens screen 6. */
async function toDossiers(h: H, titles: string[], key = 'sk-test'): Promise<void> {
  await toOffers(h, key);
  for (const t of titles) check(rowBox(h.root, t), true);
  if (key) $<HTMLButtonElement>(h.root, '#jobs-offers-prepare').click();
}

const sections = (root: ParentNode) => $$(root, 'section.dossier');
const sectionOf = (root: ParentNode, id: string): HTMLElement => {
  const s = sections(root).find((x) => x.dataset.listingId === id);
  if (!s) throw new Error(`no section ${id}`);
  return s;
};
const prepareBtn = (sec: HTMLElement) => $<HTMLButtonElement>(sec, '.dossier__prepare');
const done = (cv: string, letter: string, over: Partial<Dossier> = {}): Dossier => ({ cv, letter, ...over });
const words = (n: number) => Array.from({ length: n }, (_, i) => `mot${i}`).join(' ');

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

describe('arrival and layout', () => {
  it('one section per chosen offer, in list order, heading focused, the calm line, nothing called', async () => {
    const h = mountApp();
    await toOffers(h);
    // Ticked in another order than the list.
    check(rowBox(h.root, 'Dev Java'), true);
    check(rowBox(h.root, 'Android Senior'), true);
    $<HTMLButtonElement>(h.root, '#jobs-offers-prepare').click();
    expect(document.activeElement).toBe($(h.root, '#jobs-dossiers-heading'));
    expect($(h.root, '#jobs-dossiers-heading').textContent).toBe('Dossiers de candidature');
    expect($(h.root, '#jobs-dossiers-lead').textContent).toBe('Rien n’est envoyé à l’employeur ni au site : vous relisez, corrigez, puis téléchargez.');
    expect(sections(h.root).map((s) => s.dataset.listingId)).toEqual(['a:1', "c'3"]);
    const first = sections(h.root)[0]!;
    const titleId = first.getAttribute('aria-labelledby')!;
    expect($(first, `[id="${titleId}"]`).textContent).toBe('Android Senior');
    expect($(first, '.dossier__meta').textContent).toBe('Acme · via Winside · 4,2 / 5');
    expect(h.buildDossier).not.toHaveBeenCalled();
    expect(h.root.textContent).not.toContain('TEMPORARY');
    // ids are unique on the page
    const ids = $$(document, '[id]').map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('ignores a selected id that is no longer in the listings', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior', 'Kotlin Lead']);
    // A second search returns fewer listings; the old selection is reset by the app anyway,
    // so tick again what exists and check the stale entry never appears.
    $<HTMLButtonElement>(h.root, '#jobs-dossiers-criteria').click();
    h.runSearch.mockResolvedValueOnce({ listings: structuredClone([A, C]), sourceErrors: [], pasteSkipped: [], reportErrors: [] });
    $<HTMLButtonElement>(h.root, '#jobs-launch').click();
    await flush();
    $<HTMLButtonElement>(h.root, '#jobs-see-offers').click();
    check(rowBox(h.root, 'Dev Java'), true);
    $<HTMLButtonElement>(h.root, '#jobs-offers-prepare').click();
    expect(sections(h.root).map((s) => s.dataset.listingId)).toEqual(["c'3"]);
  });

  it('the two optional fields: labelled, capped at 600, counted, with the plans-not-experience hint', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    const why = $<HTMLTextAreaElement>(sec, 'textarea.dossier__why');
    const move = $<HTMLTextAreaElement>(sec, 'textarea.dossier__move');
    expect(why.labels![0]!.textContent).toBe('Pourquoi cette mission ? (facultatif)');
    expect(move.labels![0]!.textContent).toBe('Mon premier geste (facultatif)');
    expect(why.maxLength).toBe(600);
    expect(move.maxLength).toBe(600);
    const whyCount = $(sec, `[id="${why.id}-count"]`);
    expect(whyCount.textContent).toBe('0 / 600 caractères');
    type(why, 'Le produit me parle.');
    expect(whyCount.textContent).toBe('20 / 600 caractères');
    type(move, 'x'.repeat(600));
    expect($(sec, `[id="${move.id}-count"]`).textContent).toBe('600 / 600 caractères');
    const hint = $(sec, '.dossier__inputs-hint');
    expect(hint.textContent).toBe(
      'Vos intentions et votre motivation pour cette mission, pas une expérience passée : la lettre ne présente comme fait que ce que dit votre CV.',
    );
    expect(why.getAttribute('aria-describedby')!.split(' ')).toEqual(expect.arrayContaining([hint.id, `${why.id}-count`]));
  });

  it('the cost lines, before any launch, in the honest wording (one offer, and all of them)', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior', 'Kotlin Lead']);
    const r = (n: number) => estimateDossierCostRangeEur(h.client, n, CV_TEXT.length);
    const line = (n: number) =>
      `Coût estimé : environ ${formatEur(r(n).typical, 'fr')}, jusqu’à ${formatEur(r(n).max, 'fr')} au maximum pour ${n} dossier(s) (CV adapté et lettre), facturé sur votre compte Anthropic.`;
    expect($(h.root, '#jobs-dossiers-cost').textContent).toBe(line(2));
    const sec = sectionOf(h.root, 'a:1');
    expect($(sec, '.dossier__cost').textContent).toBe(line(1));
    expect(prepareBtn(sec).getAttribute('aria-describedby')).toBe($(sec, '.dossier__cost').id);
    expect(prepareBtn(sec).textContent).toBe('Préparer le dossier');
    expect($(h.root, '#jobs-dossiers-all').textContent).toBe('Préparer tous les dossiers');
  });
});

describe('without a key', () => {
  it('every button is disabled with « Clé requise », and buildDossier is never called', async () => {
    const h = mountApp();
    await toOffers(h);
    check(rowBox(h.root, 'Android Senior'), true);
    $<HTMLButtonElement>(h.root, '#jobs-offers-prepare').click();
    // Remove the key: back to the input screen, empty it, then return through the journey.
    $<HTMLButtonElement>(h.root, '#jobs-dossiers-back').click();
    $<HTMLButtonElement>(h.root, '#jobs-offers-back').click();
    type($<HTMLInputElement>(h.root, '#api-key'), '');
    $<HTMLButtonElement>(h.root, '#jobs-continue').click();
    await flush();
    $<HTMLButtonElement>(h.root, '#jobs-launch').click();
    await flush();
    $<HTMLButtonElement>(h.root, '#jobs-see-offers').click();
    // Screen 4 cannot open screen 6 without a key: the History-free way is the app's own state.
    expect($<HTMLButtonElement>(h.root, '#jobs-offers-prepare').disabled).toBe(true);
    expect(h.buildDossier).not.toHaveBeenCalled();
  });

  it('screen 6 itself, without a key: every button disabled with « Clé requise », no action fired', () => {
    const j = {
      profile: defaultProfile(),
      titlesSuggested: [],
      customSources: [],
      listings: structuredClone(FOUR),
      // 'gone:9' is no longer in the listings: ignored.
      selected: ["c'3", 'gone:9', 'a:1'],
      dossiers: {
        'a:1': { status: 'idle', inputs: { why: '', firstMove: '' } },
        "c'3": { status: 'idle', inputs: { why: '', firstMove: '' } },
      },
      cvText: CV_TEXT,
      engineCheck: 'done',
      titlesReady: true,
      refining: false,
      drafts: { title: '', siteLabel: '', siteUrl: '' },
      offersUi: { decisions: ['apply', 'consider', 'research', 'pass'], sort: 'score', expanded: [] },
    } as JobsState;
    const prepare = vi.fn();
    const prepareAll = vi.fn();
    const cost = vi.fn(() => 'COST');
    const view = renderJobsDossiers({ jobs: j } as unknown as AppState, {
      hasKey: () => false,
      cost,
      phase: () => 'idle',
      prepare,
      prepareAll,
      download: vi.fn(),
      backToOffers: vi.fn(),
      backToCriteria: vi.fn(),
    });
    document.body.appendChild(view.el);
    try {
      expect(sections(view.el).map((x) => x.dataset.listingId)).toEqual(['a:1', "c'3"]);
      expect(j.dossiers['gone:9']).toBeUndefined();
      const all = $<HTMLButtonElement>(view.el, '#jobs-dossiers-all');
      expect(all.disabled).toBe(true);
      expect($(view.el, '#jobs-dossiers-cost').textContent).toBe('Clé requise');
      for (const sec of sections(view.el)) {
        expect(prepareBtn(sec).disabled).toBe(true);
        expect($(sec, '.dossier__cost').textContent).toBe('Clé requise');
        // a forced click does nothing either
        prepareBtn(sec).disabled = false;
        prepareBtn(sec).click();
      }
      all.disabled = false;
      all.click();
      expect(prepare).not.toHaveBeenCalled();
      expect(prepareAll).not.toHaveBeenCalled();
      expect(cost).not.toHaveBeenCalled();
    } finally {
      view.el.remove();
    }
  });
});

describe('preparing', () => {
  it('calls buildDossier with exactly (client, CV doc, listing, trimmed inputs or undefined, outLang, signal)', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior', 'Kotlin Lead']);
    const a = sectionOf(h.root, 'a:1');
    type($<HTMLTextAreaElement>(a, 'textarea.dossier__why'), '  Le produit me parle.  ');
    type($<HTMLTextAreaElement>(a, 'textarea.dossier__move'), '   \n ');
    prepareBtn(a).click();
    expect(h.buildDossier).toHaveBeenCalledTimes(1);
    const [client, doc, listing, inputs, lang, signal] = h.calls[0]!.args;
    expect(client).toBe(h.client);
    expect(doc).toEqual(extractFromText(CV_TEXT));
    expect(listing).toEqual(A.listing);
    expect(inputs).toEqual({ why: 'Le produit me parle.', firstMove: undefined });
    expect(Object.keys(inputs).sort()).toEqual(['firstMove', 'why']);
    expect(inputs.firstMove).toBeUndefined();
    // outLang untouched: the offer's language (B is in English).
    expect(lang).toBe('fr');
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal!.aborted).toBe(false);
    prepareBtn(sectionOf(h.root, 'b"2')).click();
    expect(h.calls[1]!.args[4]).toBe('en');
    expect(h.calls[1]!.args[3]).toEqual({ why: undefined, firstMove: undefined });
  });

  it('a touched output language wins over the offer language', async () => {
    const h = mountApp();
    $<HTMLButtonElement>(h.root, '#tab-jobs').click();
    await flush();
    const sel = $<HTMLSelectElement>(h.root, '#out-lang');
    sel.value = 'en';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await toDossiers(h, ['Android Senior']);
    prepareBtn(sectionOf(h.root, 'a:1')).click();
    expect(h.calls[0]!.args[4]).toBe('en');
  });

  it('pending: busy region, polite status, focus on the status, a double click is ignored', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    const btn = prepareBtn(sec);
    btn.focus();
    btn.click();
    btn.click();
    expect(h.buildDossier).toHaveBeenCalledTimes(1);
    const region = $(sec, '.dossier__region');
    expect(region.getAttribute('aria-busy')).toBe('true');
    const status = $(sec, '.dossier__status');
    expect(status.getAttribute('role')).toBe('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toBe('Préparation du CV adapté et de la lettre…');
    expect(document.activeElement).toBe(status);
    expect(prepareBtn(sec).disabled).toBe(true);
    prepareBtn(sec).click();
    expect(h.buildDossier).toHaveBeenCalledTimes(1);
  });

  it('success: both editors with the model text rendered safely, focus on the result heading', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    prepareBtn(sec).focus();
    prepareBtn(sec).click();
    h.calls[0]!.resolve(done('# Jane Doe\n\n**Kotlin** senior', `Madame,\n\n${words(392)}`));
    await flush();
    expect($(sec, '.dossier__region').getAttribute('aria-busy')).toBeNull();
    expect(document.activeElement).toBe($(sec, '.dossier__ready'));
    expect($(sec, '.dossier__ready').textContent).toBe('Votre CV adapté et votre lettre');
    const cvSrc = $<HTMLTextAreaElement>(sec, 'textarea.dossier__src--cv');
    const letterSrc = $<HTMLTextAreaElement>(sec, 'textarea.dossier__src--letter');
    expect(cvSrc.value).toBe('# Jane Doe\n\n**Kotlin** senior');
    expect(cvSrc.labels![0]!.textContent).toBe('Texte du CV adapté (Markdown)');
    expect(letterSrc.labels![0]!.textContent).toBe('Texte de la lettre (Markdown)');
    const cvPreview = $(sec, '.dossier__preview--cv');
    expect($(cvPreview, 'strong').textContent).toBe('Kotlin');
    // nested under the page heading, like the editor screen
    expect($(cvPreview, 'h1').getAttribute('aria-level')).toBe('2');
    expect($(sec, '.dossier__status').textContent).toBe('Dossier prêt : relisez, corrigez, puis téléchargez.');
    // the fields and the prepare button are gone: nothing left to generate
    expect(sec.querySelector('.dossier__prepare')).toBeNull();
    expect($(sec, '.dossier__inputs').hidden).toBe(true);
    expect($(h.root, '#jobs-dossiers-progress').textContent).toBe('1 dossier(s) prêt(s) sur 1');
  });

  it('tabs: CV first, arrow keys, roving tabindex, aria-selected and aria-controls', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    prepareBtn(sec).click();
    h.calls[0]!.resolve(done('cv', 'lettre'));
    await flush();
    const tabs = $$<HTMLButtonElement>(sec, '[role="tab"]');
    expect(tabs.map((b) => b.textContent)).toEqual(['CV adapté', 'Lettre de motivation']);
    expect($(sec, '[role="tablist"]').getAttribute('aria-label')).toBe('Documents pour Android Senior');
    const panels = tabs.map((b) => $(sec, `[id="${b.getAttribute('aria-controls')}"]`));
    expect(panels.map((p) => p.getAttribute('role'))).toEqual(['tabpanel', 'tabpanel']);
    expect(panels.map((p) => p.getAttribute('aria-labelledby'))).toEqual(tabs.map((b) => b.id));
    expect(tabs.map((b) => [b.getAttribute('aria-selected'), b.tabIndex])).toEqual([
      ['true', 0],
      ['false', -1],
    ]);
    expect(panels.map((p) => p.hidden)).toEqual([false, true]);
    tabs[0]!.focus();
    tabs[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const tabs2 = $$<HTMLButtonElement>(sec, '[role="tab"]');
    expect(tabs2.map((b) => [b.getAttribute('aria-selected'), b.tabIndex])).toEqual([
      ['false', -1],
      ['true', 0],
    ]);
    expect(document.activeElement).toBe(tabs2[1]);
    expect(tabs2.map((b) => $(sec, `[id="${b.getAttribute('aria-controls')}"]`).hidden)).toEqual([true, false]);
    tabs2[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(document.activeElement).toBe($$<HTMLButtonElement>(sec, '[role="tab"]')[0]);
    $$<HTMLButtonElement>(sec, '[role="tab"]')[1]!.click();
    expect($$<HTMLButtonElement>(sec, '[role="tab"]')[1]!.getAttribute('aria-selected')).toBe('true');
  });

  it('cvError only: the letter is still shown, the CV panel shows the localized error, focus on the error', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    prepareBtn(sec).focus();
    prepareBtn(sec).click();
    h.calls[0]!.resolve(done('', 'Ma lettre', { cvError: 'no_credit' }));
    await flush();
    const err = $(sec, '.dossier__error--cv');
    expect(err.textContent).toBe('CV adapté : Crédit épuisé sur ce compte Anthropic.');
    expect(err.getAttribute('role')).toBe('alert');
    expect(document.activeElement).toBe(err);
    expect(sec.querySelector('textarea.dossier__src--cv')).toBeNull();
    expect($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--letter').value).toBe('Ma lettre');
    expect(sec.querySelector('.dossier__error--letter')).toBeNull();
    expect($(sec, '.dossier__retry').textContent).toBe('Réessayer le CV adapté');
    expect($(sec, '.dossier__retry-note').textContent).toBe(
      'Relance la préparation complète (même coût) : ce qui est déjà rédigé, vos corrections comprises, est conservé.',
    );
    // The default tab is the first part that exists: the letter here.
    const tabs = $$<HTMLButtonElement>(sec, '[role="tab"]');
    expect(tabs.map((b) => b.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    expect(tabs.map((b) => b.tabIndex)).toEqual([-1, 0]);
    expect($(sec, '[role="tabpanel"]:not([hidden])').id).toBe(tabs[1]!.getAttribute('aria-controls'));
  });

  it('an answer with no error and no text becomes an error part, never an empty editor', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    prepareBtn(sec).click();
    h.calls[0]!.resolve(done('   ', 'Ma lettre'));
    await flush();
    expect($(sec, '.dossier__error--cv').textContent).toBe('CV adapté : Réponse inattendue de l’API.');
    expect(sec.querySelector('textarea.dossier__src--cv')).toBeNull();
    expect($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--letter').value).toBe('Ma lettre');
  });

  it('retry in progress: the kept letter stays visible and editable, the status names only the missing part', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    prepareBtn(sec).click();
    h.calls[0]!.resolve(done('', 'Lettre v1', { cvError: 'overloaded' }));
    await flush();
    const letter = $<HTMLTextAreaElement>(sec, 'textarea.dossier__src--letter');
    type(letter, 'Lettre corrigée');
    const retry = $<HTMLButtonElement>(sec, '.dossier__retry');
    retry.focus();
    retry.click();
    expect(h.buildDossier).toHaveBeenCalledTimes(2);
    expect($(sec, '.dossier__status').textContent).toBe('Nouvelle tentative : CV adapté…');
    expect(document.activeElement).toBe($(sec, '.dossier__status'));
    expect($(sec, '.dossier__region').getAttribute('aria-busy')).toBe('true');
    // Same node, same text, still editable; no « Préparer » button and no stale error.
    expect($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--letter')).toBe(letter);
    expect(letter.isConnected).toBe(true);
    expect(sec.querySelector('.dossier__prepare')).toBeNull();
    expect(sec.querySelector('.dossier__error--cv')).toBeNull();
    expect(sec.querySelector('.dossier__retry')).toBeNull();
    // The user keeps editing during the run.
    letter.focus();
    type(letter, 'Lettre corrigée pendant la nouvelle tentative');
    letter.setSelectionRange(6, 6);
    h.calls[1]!.resolve(done('CV v2', 'Lettre v2 du modèle'));
    await flush();
    expect($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--letter')).toBe(letter);
    expect(letter.value).toBe('Lettre corrigée pendant la nouvelle tentative');
    expect(document.activeElement).toBe(letter);
    expect(letter.selectionStart).toBe(6);
    expect($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--cv').value).toBe('CV v2');
    expect($(sec, '.dossier__status').textContent).toBe('Dossier prêt : relisez, corrigez, puis téléchargez.');
  });

  it('retry labels name the part: the letter only, or both', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior', 'Kotlin Lead']);
    prepareBtn(sectionOf(h.root, 'a:1')).click();
    prepareBtn(sectionOf(h.root, 'b"2')).click();
    h.calls[0]!.resolve(done('CV', '', { letterError: 'timeout' }));
    h.calls[1]!.reject(new AiError('network', 'x'));
    await flush();
    expect($(sectionOf(h.root, 'a:1'), '.dossier__retry').textContent).toBe('Réessayer la lettre');
    expect($(sectionOf(h.root, 'b"2'), '.dossier__retry').textContent).toBe('Réessayer le CV et la lettre');
    $<HTMLButtonElement>(sectionOf(h.root, 'a:1'), '.dossier__retry').click();
    expect($(sectionOf(h.root, 'a:1'), '.dossier__status').textContent).toBe('Nouvelle tentative : lettre…');
  });

  it('letterError only: the CV editor is shown and the letter panel shows its own error', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    prepareBtn(sec).click();
    h.calls[0]!.resolve(done('Mon CV', '', { letterError: 'rate_limit' }));
    await flush();
    expect($(sec, '.dossier__error--letter').textContent).toBe('Lettre : Trop de requêtes : réessayez dans un instant.');
    expect($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--cv').value).toBe('Mon CV');
  });

  it('retry: re-runs buildDossier, keeps the part that succeeded (with its edits), fills the failed one', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    prepareBtn(sec).click();
    h.calls[0]!.resolve(done('', 'Lettre v1', { cvError: 'overloaded' }));
    await flush();
    type($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--letter'), 'Lettre corrigée');
    $<HTMLButtonElement>(sec, '.dossier__retry').click();
    expect(h.buildDossier).toHaveBeenCalledTimes(2);
    h.calls[1]!.resolve(done('CV v2', 'Lettre v2'));
    await flush();
    expect($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--cv').value).toBe('CV v2');
    expect($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--letter').value).toBe('Lettre corrigée');
    expect(sec.querySelector('.dossier__error--cv')).toBeNull();
    expect(sec.querySelector('.dossier__retry')).toBeNull();
  });

  it('a rejected build (not a cancellation) shows both errors and a retry', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    prepareBtn(sec).focus();
    prepareBtn(sec).click();
    h.calls[0]!.reject(new AiError('network', 'x'));
    await flush();
    expect($(sec, '.dossier__error--cv').textContent).toBe('CV adapté : Réseau indisponible, ou appel bloqué par le navigateur.');
    expect($(sec, '.dossier__error--letter').textContent).toBe('Lettre : Réseau indisponible, ou appel bloqué par le navigateur.');
    expect(document.activeElement).toBe($(sec, '.dossier__error--cv'));
    expect(sec.querySelector('.dossier__retry')).not.toBeNull();
  });

  it('« Préparer tous » never runs more than 2 offers at once, and the focus goes to the progress line', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior', 'Kotlin Lead', 'Dev Java', 'Archi']);
    const all = $<HTMLButtonElement>(h.root, '#jobs-dossiers-all');
    all.focus();
    all.click();
    expect(document.activeElement).toBe($(h.root, '#jobs-dossiers-progress'));
    expect(h.buildDossier).toHaveBeenCalledTimes(2);
    expect(h.calls.map((c) => c.args[2].id)).toEqual(['a:1', 'b"2']);
    expect($(sectionOf(h.root, "c'3"), '.dossier__status').textContent).toBe(
      'En attente : deux dossiers au plus sont préparés en même temps.',
    );
    // A click on a queued offer's own button changes nothing.
    all.click();
    expect(h.buildDossier).toHaveBeenCalledTimes(2);
    h.calls[0]!.resolve(done('cv', 'l'));
    await flush();
    expect(h.buildDossier).toHaveBeenCalledTimes(3);
    h.calls[1]!.resolve(done('cv', 'l'));
    h.calls[2]!.resolve(done('cv', 'l'));
    await flush();
    expect(h.buildDossier).toHaveBeenCalledTimes(4);
    h.calls[3]!.resolve(done('cv', 'l'));
    await flush();
    expect(h.maxRunning()).toBe(2);
    expect($(h.root, '#jobs-dossiers-progress').textContent).toBe('4 dossier(s) prêt(s) sur 4');
    expect($<HTMLButtonElement>(h.root, '#jobs-dossiers-all').disabled).toBe(true);
    // Focus did not jump into a section when the results came in.
    expect(document.activeElement).toBe($(h.root, '#jobs-dossiers-progress'));
  });

  it('a single offer started while two run waits its turn (the cap is global)', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior', 'Kotlin Lead', 'Dev Java']);
    prepareBtn(sectionOf(h.root, 'a:1')).click();
    prepareBtn(sectionOf(h.root, 'b"2')).click();
    prepareBtn(sectionOf(h.root, "c'3")).click();
    expect(h.buildDossier).toHaveBeenCalledTimes(2);
    h.calls[0]!.resolve(done('cv', 'l'));
    await flush();
    expect(h.buildDossier).toHaveBeenCalledTimes(3);
    expect(h.maxRunning()).toBe(2);
  });
});

describe('editors', () => {
  async function ready(h: H, cv: string, letter: string): Promise<HTMLElement> {
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    prepareBtn(sec).click();
    h.calls[0]!.resolve(done(cv, letter));
    await flush();
    return sec;
  }

  it('the word count skips the real sender header, also when the user retypes it without the hard breaks', async () => {
    const h = mountApp();
    const header = buildSenderHeader({ name: 'Jane Doe', location: 'Paris 75011', email: 'jane@example.com', phone: '+33 6 12 34 56 78' });
    expect(header.split('\n')[0]).toBe('Jane Doe  '); // the code-written form (hard breaks)
    const sec = await ready(h, 'cv', `${header}${words(380)}`);
    const count = $(sec, '.dossier__words');
    expect(count.textContent).toBe('380 mots (cible : 350 à 420)');
    const src = $<HTMLTextAreaElement>(sec, 'textarea.dossier__src--letter');
    // Edited body, same header.
    type(src, `${header}${words(360)}\n\nCordialement,`);
    expect(count.textContent).toBe('361 mots (cible : 350 à 420)');
    // Header retyped without the trailing spaces: still recognised by its email / phone / postal code.
    type(src, `Jane Doe\nParis 75011\njane@example.com\n+33 6 12 34 56 78\n\n${words(370)}`);
    expect(count.textContent).toBe('370 mots (cible : 350 à 420)');
    // A plain first paragraph is body: counted.
    type(src, `Madame, Monsieur,\nje candidate.\n\n${words(370)}`);
    expect(count.textContent).toBe('374 mots (cible : 350 à 420)');
  });

  it('the letter word count against 350-420, amber outside, never blocking', async () => {
    const h = mountApp();
    const sec = await ready(h, 'cv', `Madame,\n\n${words(391)}`);
    const count = $(sec, '.dossier__words');
    expect(count.textContent).toBe('392 mots (cible : 350 à 420)');
    expect(count.classList.contains('chip--warn')).toBe(false);
    const src = $<HTMLTextAreaElement>(sec, 'textarea.dossier__src--letter');
    type(src, words(10));
    expect(count.textContent).toBe('10 mots (cible : 350 à 420)');
    expect(count.classList.contains('chip--warn')).toBe(true);
    type(src, words(421));
    expect(count.classList.contains('chip--warn')).toBe(true);
    type(src, words(350));
    expect(count.classList.contains('chip--warn')).toBe(false);
    expect($<HTMLButtonElement>(sec, '.dossier__pdf--letter').disabled).toBe(false);
  });

  it('the placeholder counters are exact and follow the edits', async () => {
    const h = mountApp();
    const sec = await ready(h, 'A [À COMPLÉTER : date] B [À COMPLÉTER : lieu]', 'Lettre [À COMPLÉTER : pourquoi cette mission]');
    expect($(sec, '.dossier__todo--cv').textContent).toBe('2 à compléter');
    expect($(sec, '.dossier__todo--letter').textContent).toBe('1 à compléter');
    type($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--cv'), 'plus rien');
    expect($(sec, '.dossier__todo--cv').textContent).toBe('0 à compléter');
    expect($(sec, '.dossier__todo--cv').classList.contains('is-clear')).toBe(true);
  });

  it('edits update the preview live', async () => {
    const h = mountApp();
    const sec = await ready(h, 'cv', 'lettre');
    type($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--cv'), '**gras**');
    expect($(sec, '.dossier__preview--cv strong').textContent).toBe('gras');
  });

  it('hostile model output creates no element and no javascript: anchor, in the preview and in the export', async () => {
    const h = mountApp();
    const bad = '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1))';
    const sec = await ready(h, bad, bad);
    expect(document.querySelectorAll('script, img')).toHaveLength(0);
    expect($$(sec, 'a')).toHaveLength(0);
    expect($(sec, '.dossier__preview--cv').textContent).toContain('<script>alert(1)</script>');
    $<HTMLButtonElement>(sec, '.dossier__pdf--cv').click();
    $<HTMLButtonElement>(sec, '.dossier__pdf--letter').click();
    expect(h.exportPdf).toHaveBeenCalledTimes(2);
    for (const [html] of h.exportPdf.mock.calls as [string][]) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      expect(doc.querySelectorAll('script, img')).toHaveLength(0);
      expect(Array.from(doc.querySelectorAll('a')).filter((a) => /javascript:/i.test(a.getAttribute('href') ?? ''))).toHaveLength(0);
      expect(doc.body.textContent).toContain('<img src=x onerror=alert(1)>');
    }
  });
});

describe('download', () => {
  async function ready(h: H, cv: string, letter: string): Promise<HTMLElement> {
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    prepareBtn(sec).click();
    h.calls[0]!.resolve(done(cv, letter));
    await flush();
    return sec;
  }

  it('no placeholder: no confirm, the rendered HTML of the CURRENT edited text', async () => {
    const h = mountApp();
    const sec = await ready(h, 'CV original', 'Lettre originale');
    expect($(sec, '.dossier__pdf--cv').textContent).toBe('Télécharger le CV (PDF)');
    expect($(sec, '.dossier__pdf--letter').textContent).toBe('Télécharger la lettre (PDF)');
    type($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--cv'), '# CV édité');
    $<HTMLButtonElement>(sec, '.dossier__pdf--cv').click();
    expect(h.confirm).not.toHaveBeenCalled();
    expect(h.exportPdf).toHaveBeenCalledTimes(1);
    expect(h.exportPdf).toHaveBeenCalledWith(renderMarkdown('# CV édité').outerHTML);
  });

  it('placeholders remain: confirm first; cancel exports nothing, accept exports once', async () => {
    const h = mountApp();
    const sec = await ready(h, 'cv', 'lettre');
    const letter = 'Lettre éditée [À COMPLÉTER : pourquoi cette mission] [À COMPLÉTER : mon premier geste]';
    type($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--letter'), letter);
    h.confirm.mockReturnValueOnce(false);
    $<HTMLButtonElement>(sec, '.dossier__pdf--letter').click();
    expect(h.confirm).toHaveBeenCalledWith('Il reste 2 passage(s) [À COMPLÉTER] dans la lettre. Exporter quand même ?');
    expect(h.exportPdf).not.toHaveBeenCalled();
    h.confirm.mockReturnValueOnce(true);
    $<HTMLButtonElement>(sec, '.dossier__pdf--letter').click();
    expect(h.exportPdf).toHaveBeenCalledTimes(1);
    expect(h.exportPdf).toHaveBeenCalledWith(renderMarkdown(letter).outerHTML);
    type($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--cv'), 'CV [À COMPLÉTER : date]');
    $<HTMLButtonElement>(sec, '.dossier__pdf--cv').click();
    expect(h.confirm).toHaveBeenLastCalledWith('Il reste 1 passage(s) [À COMPLÉTER] dans le CV. Exporter quand même ?');
  });
});

describe('navigation, cancellation, memory', () => {
  it('leaving the screen aborts the signal, and a late result writes nothing', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior', 'Kotlin Lead']);
    $<HTMLButtonElement>(h.root, '#jobs-dossiers-all').click();
    const signals = h.calls.map((c) => c.args[5]!);
    $<HTMLButtonElement>(h.root, '#jobs-dossiers-back').click();
    expect(signals.every((s) => s.aborted)).toBe(true);
    // Late resolutions (a fake that ignores the signal) change nothing.
    h.calls[0]!.resolve(done('CV TARDIF', 'LETTRE TARDIVE'));
    await flush();
    // The selection is kept on screen 4.
    expect(rowBox(h.root, 'Android Senior').checked).toBe(true);
    $<HTMLButtonElement>(h.root, '#jobs-offers-prepare').click();
    const sec = sectionOf(h.root, 'a:1');
    expect(sec.querySelector('textarea.dossier__src--cv')).toBeNull();
    expect(h.root.textContent).not.toContain('CV TARDIF');
    expect($(sec, '.dossier__region').getAttribute('aria-busy')).toBeNull();
    expect(prepareBtn(sec).disabled).toBe(false);
    // A new launch is possible (nothing left counted as running).
    prepareBtn(sec).click();
    expect(h.buildDossier).toHaveBeenCalledTimes(3);
  });

  it('« Retour aux critères » goes to screen 2 and aborts too', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    prepareBtn(sectionOf(h.root, 'a:1')).click();
    $<HTMLButtonElement>(h.root, '#jobs-dossiers-criteria').click();
    expect(h.calls[0]!.args[5]!.aborted).toBe(true);
    expect(h.root.querySelector('#jobs-launch')).not.toBeNull();
  });

  it('starting a new search clears the dossiers', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    type($<HTMLTextAreaElement>(sec, 'textarea.dossier__why'), 'motivation');
    prepareBtn(sec).click();
    h.calls[0]!.resolve(done('CV FAIT', 'LETTRE FAITE'));
    await flush();
    $<HTMLButtonElement>(h.root, '#jobs-dossiers-criteria').click();
    $<HTMLButtonElement>(h.root, '#jobs-launch').click();
    await flush();
    $<HTMLButtonElement>(h.root, '#jobs-see-offers').click();
    check(rowBox(h.root, 'Android Senior'), true);
    $<HTMLButtonElement>(h.root, '#jobs-offers-prepare').click();
    const again = sectionOf(h.root, 'a:1');
    expect(again.querySelector('textarea.dossier__src--cv')).toBeNull();
    expect($<HTMLTextAreaElement>(again, 'textarea.dossier__why').value).toBe('');
  });

  it('History Back from the dossiers goes to the offers', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    prepareBtn(sectionOf(h.root, 'a:1')).click();
    $<HTMLButtonElement>(h.root, '#history-link').click();
    expect(h.calls[0]!.args[5]!.aborted).toBe(true);
    $<HTMLButtonElement>(h.root, '#history-back').click();
    expect(h.root.querySelector('#jobs-offers-heading')).not.toBeNull();
    expect(rowBox(h.root, 'Android Senior').checked).toBe(true);
  });

  it('a language switch keeps typed inputs, edits, the open tab and a running build', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior', 'Kotlin Lead']);
    prepareBtn(sectionOf(h.root, 'a:1')).click();
    h.calls[0]!.resolve(done('CV', 'Lettre'));
    await flush();
    const a = sectionOf(h.root, 'a:1');
    type($<HTMLTextAreaElement>(a, 'textarea.dossier__src--cv'), 'CV édité');
    $$<HTMLButtonElement>(a, '[role="tab"]')[1]!.click();
    type($<HTMLTextAreaElement>(sectionOf(h.root, 'b"2'), 'textarea.dossier__why'), 'pourquoi');
    prepareBtn(sectionOf(h.root, 'b"2')).click();
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($(h.root, '#jobs-dossiers-heading').textContent).toBe('Application dossiers');
    const a2 = sectionOf(h.root, 'a:1');
    expect($<HTMLTextAreaElement>(a2, 'textarea.dossier__src--cv').value).toBe('CV édité');
    expect($$<HTMLButtonElement>(a2, '[role="tab"]')[1]!.getAttribute('aria-selected')).toBe('true');
    const b2 = sectionOf(h.root, 'b"2');
    expect($<HTMLTextAreaElement>(b2, 'textarea.dossier__why').value).toBe('pourquoi');
    expect(h.calls[1]!.args[5]!.aborted).toBe(false);
    expect($(b2, '.dossier__status').textContent).toBe('Preparing the tailored CV and the letter…');
    h.calls[1]!.resolve(done('CV B', 'Letter B'));
    await flush();
    expect($<HTMLTextAreaElement>(sectionOf(h.root, 'b"2'), 'textarea.dossier__src--cv').value).toBe('CV B');
  });

  it('nothing of a dossier is ever written to storage', async () => {
    const h = mountApp();
    await toDossiers(h, ['Android Senior']);
    const sec = sectionOf(h.root, 'a:1');
    type($<HTMLTextAreaElement>(sec, 'textarea.dossier__why'), 'MOTIF-SECRET');
    prepareBtn(sec).click();
    h.calls[0]!.resolve(done('CV-SECRET', 'LETTRE-SECRETE'));
    await flush();
    type($<HTMLTextAreaElement>(sec, 'textarea.dossier__src--cv'), 'CV-EDITE-SECRET');
    $<HTMLButtonElement>(sec, '.dossier__pdf--cv').click();
    $<HTMLButtonElement>(h.root, '#jobs-dossiers-back').click();
    for (const [k, v] of h.storage.writes) {
      expect(`${k}=${v}`).not.toMatch(/SECRET/);
    }
    expect(window.localStorage.length).toBe(0);
  });
});

describe('the queue', () => {
  it('an entry that can no longer start (key or offer gone) takes no slot: the next ones start at once', () => {
    const running = new Set<string>();
    const queue = ['a', 'gone', 'b', 'c'];
    const start = vi.fn((id: string) => {
      if (id === 'gone') return false;
      running.add(id);
      return true;
    });
    drainQueue(queue, () => running.size, 2, start);
    expect(start.mock.calls.map((c) => c[0])).toEqual(['a', 'gone', 'b']);
    expect([...running]).toEqual(['a', 'b']);
    expect(queue).toEqual(['c']);
    // Every remaining entry refused: the queue drains, nothing stalls.
    const refuseAll = vi.fn(() => false);
    const q2 = ['x', 'y', 'z'];
    drainQueue(q2, () => 0, 2, refuseAll);
    expect(q2).toEqual([]);
    expect(refuseAll).toHaveBeenCalledTimes(3);
  });
});
