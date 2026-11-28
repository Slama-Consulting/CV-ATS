// Application shell and state machine: input → running (scene) → results ⇄ editor.
// Every external effect (client, pipeline, extraction, scene, print, confirm,
// storage) goes through AppDeps so tests run with fakes, no network, no timers.
import { createClient, type AiClient } from '../ai/client';
import { rewriteBudget, truncationRetryBudget } from '../ai/rewriter';
import { MAX_CV_CHARS, MAX_OFFER_CHARS } from '../ai/untrusted';
import { extractDocument } from '../core/extract';
import { compareKeywords } from '../core/keywords';
import { detectLangConfident } from '../core/lang';
import { getLang, setLang, t } from '../i18n';
import { runPipeline, type PipelineEvent } from '../pipeline/pipeline';
import { setSourceLabelResolver, type SearchSceneEvent } from '../scene/searchEvents';
import { detectEngine, runEngineSearch, type EngineInfo } from '../search/engineClient';
import { createExtensionClient, type ExtensionClient } from '../search/extensionClient';
import { EtaTracker, type EtaReading } from '../search/eta';
import { ExtensionSession, type ExtSource } from '../search/extensionSession';
import { buildDossier, estimateDossierCostRangeEur, type Dossier } from '../dossier/dossier';
import { estimateSearchCostRangeEur, runSearch, type SearchResult } from '../search/orchestrator';
import { parsePastedResults, parseSingleOffer } from '../search/parsePaste';
import { loadProfile, saveProfile, validateProfile } from '../search/profile';
import { buildReport, estimateReportCostEur } from '../search/report';
import { dedupe, scoreListing } from '../search/rules';
import { DEFAULT_SOURCES, loadCustomSources, saveCustomSources, type LinkSource } from '../search/sources';
import type { Listing } from '../search/types';
import { estimateTitlesCostEur, suggestTitles, suggestTitlesWithAi } from '../search/titles';
import { AiError, type AiErrorKind, type ExtractedDoc, type Lang, type Offer } from '../types';
import { focusHeading, h } from './dom';
import { currentCvText, formatEur, loadCvFile, oversizeCv, resolveCvInput } from './cvInput';
import { countPlaceholders, renderMarkdown } from './markdown';
import { exportPdf } from './pdfExport';
import { addEntry, clearHistory, clearSearchData, hasSearchData, historyEnabled, loadHistory, offerLabel, removeEntry, setHistoryEnabled } from './history';
import { renderEditor } from './screens/editor';
import { renderHistory } from './screens/history';
import { renderInput, type InputView } from './screens/input';
import { dossierComplete, renderJobsDossiers, type DossierPart, type DossierPhase, type JobsDossiersView } from './screens/jobsDossiers';
import { renderJobsOffers, type JobsOffersView } from './screens/jobsOffers';
import { mountExtensionHint, mountExtensionPanel, type ExtensionPanel } from './screens/extensionPanel';
import { renderJobsSearch, sourceHref, type JobsSearchView, type SearchSummary } from './screens/jobsSearch';
import { MAX_TITLES, jobsCatalogue, renderJobsTitles, type JobsTitlesView } from './screens/jobsTitles';
import { renderResults } from './screens/results';
import { renderRunning, type RunningView } from './screens/running';
import { createSearchScene, mountScene } from './screens/scene';
import type { AppState, DossierState, JobsState, Msg, RunState, Screen, ScreenView, Tab } from './state';

export interface SceneLike {
  handle(e: PipelineEvent): void;
  destroy(): void;
}

export interface SearchSceneLike {
  handle(e: SearchSceneEvent): void;
  destroy(): void;
}

export interface AppDeps {
  createClient(apiKey: string): AiClient;
  runPipeline: typeof runPipeline;
  extractDocument(file: File): Promise<ExtractedDoc>;
  mountScene(root: HTMLElement): SceneLike;
  /** Model CV file (PDF or image) → page images, size and type checked first. */
  loadModelFile(file: File): Promise<string[]>;
  /** `styleVars` are re-sanitized by exportPdf (fixed key allow-list). */
  exportPdf(html: string, styleVars?: Record<string, string>): void;
  confirm(message: string): boolean;
  /** May throw (private mode, blocked storage): every access is guarded. */
  storage(): Storage | undefined;
  // --- "Find missions" (optional so existing callers keep compiling; defaults are the real ones) ---
  runSearch?: typeof runSearch;
  /** Never rejects visibly: a failure means "no engine". */
  detectEngine?(): Promise<EngineInfo | undefined>;
  runEngineSearch?: typeof runEngineSearch;
  mountSearchScene?(root: HTMLElement): SearchSceneLike;
  /** The browser extension that opens the searches and reads the open tabs (absent = nothing answers). */
  extension?: ExtensionClient;
  /** Visible wait before the open tabs are read (seconds). */
  extensionCountdownSeconds?: number;
  /** Seconds a search waits, untouched, at the sites to open before skipping them by itself. */
  pasteAutoSkipSeconds?: number;
  /** The evaluation report of one listing (screen 4, on demand). */
  buildReport?: typeof buildReport;
  /** The tailored CV and the letter of one listing (screen 6, on demand). */
  buildDossier?: typeof buildDossier;
  /** Epoch milliseconds: the age of a listing. */
  now?(): number;
}

export interface AppContext {
  getClient(): AiClient | undefined;
  getUiLang(): Lang;
  getOutLang(): Lang;
  extractDocument(file: File): Promise<ExtractedDoc>;
  loadModelFile(file: File): Promise<string[]>;
  exportPdf(html: string, styleVars?: Record<string, string>): void;
  confirm(message: string): boolean;
}

/**
 * Mounts the model-CV screen into `root`. May return a cleanup, called before the
 * panel is emptied (tab left, language switch, screen rebuilt, app destroyed).
 */
export type ModelCvMount = (root: HTMLElement, ctx: AppContext) => (() => void) | void;

let modelMount: ModelCvMount | undefined;

/** Task 12 registers the "reformat to a model" screen here. */
export function registerModelCvScreen(mount: ModelCvMount | undefined): void {
  modelMount = mount;
}

export const KEY_STORAGE = 'cvpanel.apiKey';

/**
 * Starts queued ids while fewer than `max` run. An id that cannot start (`start` returns false)
 * takes no slot and the next one is tried at once: the queue never stalls on a refused entry.
 */
export function drainQueue(queue: string[], running: () => number, max: number, start: (id: string) => boolean): void {
  while (running() < max && queue.length > 0) start(queue.shift()!);
}
export const MIN_ROOM_MS = 1500;
/** Minimum time of a search step (spec section 8), handed to the orchestrator. */
export const MIN_STEP_MS = 600;

// Cost estimate, an UPPER bound shown as "up to": 3 review rooms + 3 re-check
// rooms (1500 output tokens each) + the writer's questions (1000) + the rewrite,
// which may be sent twice (the no-invention retry), each time possibly re-sent
// once with a 1.5x budget after a truncated reply. Every call carries the capped
// CV and offer plus the prompt itself.
const REVIEW_CALLS = 6;
const REVIEW_OUTPUT_TOKENS = 1500;
const QUESTIONS_OUTPUT_TOKENS = 1000;
const REWRITE_PASSES = 2;
const PROMPT_OVERHEAD_CHARS = 3000;

export function estimateAnalysisCostEur(client: AiClient, cvChars: number, offerChars: number): number {
  const budget = rewriteBudget(cvChars);
  const rewriteCalls = REWRITE_PASSES * 2;
  const calls = REVIEW_CALLS + 1 + rewriteCalls;
  const output =
    REVIEW_CALLS * REVIEW_OUTPUT_TOKENS +
    QUESTIONS_OUTPUT_TOKENS +
    REWRITE_PASSES * (budget + truncationRetryBudget(budget));
  return client.estimateCostEur(calls * (cvChars + offerChars + PROMPT_OVERHEAD_CHARS), output);
}
const TITLE_MAX_CHARS = 80;
const TITLE_MAX_WORDS = 8;
// A pasted link, with or without a scheme: "https://…", "www.…", or a bare domain
// followed by a path or query ("indeed.fr/emploi/123"). A bare lowercase "name.tld"
// only counts for job-site TLDs that are not also tech suffixes (no .js/.net/.io),
// so tool names like "Node.js", "ASP.NET", "vb.net" or "socket.io" are not links.
const URL_TOKEN = /^(?:https?:\/\/\S+|www\.\S+\.\S+|(?:[a-z0-9-]+\.)+(?!(?:js|ts|py|rb|io|sh|net|go|md)[/?#])[a-z]{2,}[/?#]\S*)$/i;
const BARE_DOMAIN = /^(?:[a-z0-9-]+\.)+(?:com|fr|org|co|uk|de|be|ch|ca|eu|lu|ma|tn|dz|jobs|info)$/;
const MAX_WORDS_WITH_LINK = 3;

/** A link alone, or a link with at most three other words: not a posting text. */
function isLinkPaste(text: string): boolean {
  const tokens = text.split(/\s+/).filter(Boolean);
  const isLink = (w: string) => {
    const t = w.replace(/^[(<«"']+|[)>»"'.,;:!]+$/g, '');
    return URL_TOKEN.test(t) || BARE_DOMAIN.test(t);
  };
  const links = tokens.filter(isLink).length;
  return links > 0 && tokens.length - links <= MAX_WORDS_WITH_LINK;
}

function defaultDeps(): Required<AppDeps> {
  return {
    runSearch,
    detectEngine: () => detectEngine(),
    runEngineSearch,
    mountSearchScene: (root) => createSearchScene(root),
    extension: createExtensionClient(),
    extensionCountdownSeconds: 10,
    pasteAutoSkipSeconds: 30,
    buildReport,
    buildDossier,
    now: () => Date.now(),
    createClient,
    runPipeline,
    extractDocument: (f) => extractDocument(f),
    mountScene: (root) => mountScene(root),
    // Loaded with the model screen's chunk, not the main bundle.
    loadModelFile: (f) => import('../core/modelFile').then((m) => m.loadModelFile(f, { downscale: m.browserDownscale })),
    exportPdf,
    confirm: (m) => window.confirm(m),
    storage: () => window.localStorage,
  };
}

export function createApp(root: HTMLElement, partial: Partial<AppDeps> = {}): { destroy(): void } {
  const deps = { ...defaultDeps(), ...partial } as Required<AppDeps>;

  const store = {
    get(): string | null {
      try {
        return deps.storage()?.getItem(KEY_STORAGE) ?? null;
      } catch {
        return null;
      }
    },
    set(v: string): void {
      try {
        deps.storage()?.setItem(KEY_STORAGE, v);
      } catch {
        // storage unavailable: the key simply stays in memory
      }
    },
    remove(): void {
      try {
        deps.storage()?.removeItem(KEY_STORAGE);
      } catch {
        // nothing to do
      }
    },
  };

  const stored = store.get();
  const state: AppState = {
    screen: 'input',
    tab: 'analyze',
    key: stored ?? '',
    remember: stored !== null,
    cvText: '',
    offerText: '',
    offerLink: '',
    outLang: getLang(),
    outLangTouched: false,
    editorText: '',
  };

  let cached: { key: string; client: AiClient } | undefined;
  function getClient(): AiClient | undefined {
    const key = state.key.trim();
    if (!key) return undefined;
    if (cached?.key !== key) cached = { key, client: deps.createClient(key) };
    return cached.client;
  }

  const ctx: AppContext = {
    getClient,
    getUiLang: () => getLang(),
    getOutLang: () => state.outLang,
    extractDocument: (f) => deps.extractDocument(f),
    loadModelFile: (f) => deps.loadModelFile(f),
    exportPdf: (html, vars) => deps.exportPdf(html, vars),
    confirm: (m) => deps.confirm(m),
  };

  // --- Shell ---
  const skip = h('a', { class: 'skip-link', href: '#main' });
  const brandName = h('span', { class: 'brand__name' });
  const langGroup = h('div', { class: 'lang-toggle', role: 'group' });
  const langButtons = (['fr', 'en'] as const).map((l) =>
    h(
      'button',
      { type: 'button', class: 'lang-toggle__btn', 'data-lang': l, lang: l, onclick: () => switchLang(l) },
      l.toUpperCase(),
    ),
  );
  langGroup.append(...langButtons);
  const historyBtn = h('button', { type: 'button', id: 'history-link', class: 'history-link', onclick: () => openHistory() });
  const header = h(
    'header',
    { class: 'app-header' },
    h(
      'div',
      { class: 'app-header__inner' },
      h('p', { class: 'brand' }, h('span', { class: 'brand__mark', 'aria-hidden': 'true' }), brandName),
      h('div', { class: 'app-header__tools' }, historyBtn, langGroup),
    ),
  );
  const main = h('main', { id: 'main', class: 'app-main', tabindex: -1 });
  const credit = h('p', {});
  const privacy = h('p', {});
  const footer = h('footer', { class: 'app-footer' }, h('div', { class: 'app-footer__inner' }, privacy, credit));
  const shell = h('div', { class: 'app' }, skip, header, main, footer);
  root.replaceChildren(shell);

  function relabelShell(): void {
    const lang = getLang();
    document.documentElement.lang = lang;
    document.title = t('app.title');
    skip.textContent = t('ui.skip');
    brandName.textContent = t('app.title');
    historyBtn.textContent = t('ui.history.link');
    langGroup.setAttribute('aria-label', t('ui.lang.group'));
    for (const b of langButtons) {
      const l = b.dataset.lang as Lang;
      b.setAttribute('aria-pressed', String(l === lang));
      b.setAttribute('aria-label', t(`ui.lang.${l}`));
    }
    credit.textContent = t('ui.footer.credit');
    privacy.textContent = t('ui.footer.privacy');
  }

  // --- Screens ---
  let view: ScreenView | undefined;
  let scene: SceneLike | undefined;
  let runToken = 0;
  /** Aborts the current run's API calls (Cancel, Start over, a new run, destroy). */
  let runAbort: AbortController | undefined;

  function abortRun(): void {
    runAbort?.abort();
    runAbort = undefined;
  }

  function show(screen: Screen, focus = true): void {
    view?.destroy?.();
    // The AI title request belongs to screen 2: leaving it (not re-rendering it) cancels it.
    if (screen !== 'titles') refineAbort?.abort();
    // Report requests belong to screen 4: leaving it (not re-rendering it) cancels them.
    if (screen !== 'offers') abortReports();
    // Dossier requests belong to screen 6: leaving it (not re-rendering it) cancels them.
    if (screen !== 'dossiers') abortDossiers();
    state.screen = screen;
    view = build(screen);
    historyBtn.disabled = screen === 'running';
    main.replaceChildren(view.el);
    if (focus) focusHeading(view.heading);
    if (screen === 'input' && state.tab === 'jobs') checkEngine();
  }

  // --- History (this browser only) ---
  const storage = () => deps.storage();
  /** Where "Back" returns to. */
  let cameFrom: Screen = 'input';

  function openHistory(): void {
    // A paid run in progress is never interrupted by a stray click.
    if (historyBtn.disabled) return;
    // A finished search screen is not rebuilt: Back goes to its offers, or to screen 2 without any.
    if (state.screen === 'searching') cameFrom = state.jobs?.listings.length ? 'offers' : 'titles';
    else if (state.screen !== 'history') cameFrom = state.screen;
    show('history');
  }

  function saveToHistory(run: RunState): void {
    if (!run.result || !historyEnabled(storage)) return;
    addEntry(storage, {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      at: Date.now(),
      offer: offerLabel(run.offer),
      lang: run.offer.lang,
      hasKey: run.hasKey,
      titleOnly: run.titleOnly,
      before: run.result.before,
      score: run.result.score,
      findings: run.findings,
      missingLabels: run.missingLabels,
      cv: run.result.cv,
    });
  }

  function openEntry(id: string): void {
    const e = loadHistory(storage).find((x) => x.id === id);
    if (!e) return;
    state.run = {
      // The original CV is not kept: results and editor only need the rewritten one.
      cv: { text: '', pages: 0, hasText: false },
      offer: { text: '', title: e.offer, lang: e.lang },
      hasKey: e.hasKey,
      titleOnly: e.titleOnly,
      degraded: false,
      missingLabels: e.missingLabels,
      findings: e.findings,
      roomErrors: [],
      result: { score: e.score, before: e.before, cv: e.cv },
    };
    state.editorText = e.cv;
    show('results');
  }

  function buildHistory(): ScreenView {
    const refresh = () => show('history', false);
    return renderHistory(loadHistory(storage), historyEnabled(storage), hasSearchData(storage), {
      open: openEntry,
      remove: (id) => {
        removeEntry(storage, id);
        refresh();
      },
      clearAll: () => {
        if (deps.confirm(t('ui.history.clearConfirm'))) {
          clearHistory(storage);
          // R12: the search settings and added sites are erased with the history.
          clearSearchData(storage);
          refresh();
        }
      },
      setEnabled: (on) => {
        setHistoryEnabled(storage, on);
        refresh();
      },
      back: () => {
        // Screen 6 is left for the History (its requests are cancelled): Back returns to its offers.
        const to: Screen = cameFrom === 'dossiers' ? 'offers' : cameFrom;
        show(
          ((to === 'results' || to === 'editor') && state.run?.result) || ((to === 'titles' || to === 'offers') && state.jobs) ? to : 'input',
        );
      },
    });
  }

  function build(screen: Screen): ScreenView {
    if (screen === 'history') return buildHistory();
    if (screen === 'input') return buildInput();
    if (screen === 'results') {
      return renderResults(state.run!, { download, edit: () => show('editor'), restart });
    }
    if (screen === 'editor') {
      return renderEditor(state.editorText, {
        changed: (text) => {
          state.editorText = text;
        },
        download,
        back: () => show('results'),
        restart,
      });
    }
    if (screen === 'titles') return buildTitles();
    if (screen === 'offers') return buildOffers();
    if (screen === 'dossiers') return buildDossiers();
    throw new Error(`screen ${screen} is built by startRun / startSearch, or not built yet`);
  }

  function inputView(): InputView | undefined {
    return state.screen === 'input' ? (view as InputView) : undefined;
  }

  function refreshInput(): void {
    if (!state.outLangTouched) state.outLang = defaultOutLang();
    inputView()?.refresh();
  }

  function buildInput(): InputView {
    return renderInput(state, {
      pickFile,
      removeFile: () => {
        state.cvFile = undefined;
        refreshInput();
      },
      edited: () => {
        if (state.formError) state.formError = undefined;
        if (state.jobs?.formError) state.jobs.formError = undefined;
        refreshInput();
      },
      setOutLang: (l) => {
        state.outLang = l;
        state.outLangTouched = true;
      },
      submit,
      selectTab,
      jobsContinue,
      mountModel,
      unmountModel,
      costLine,
      setKey: (v) => {
        state.key = v;
        state.keyStatus = undefined;
        if (state.remember) {
          if (v.trim()) store.set(v.trim());
          else store.remove();
        }
        refreshInput();
      },
      setRemember: (on) => {
        state.remember = on;
        if (on && state.key.trim()) store.set(state.key.trim());
        if (!on) store.remove();
      },
      test: testKey,
    });
  }

  function selectTab(tab: Tab): void {
    state.tab = tab;
    inputView()?.setTab(tab);
    if (tab === 'jobs') checkEngine();
  }

  let modelCleanup: (() => void) | undefined;

  function mountModel(panel: HTMLElement): void {
    unmountModel();
    if (modelMount) {
      modelCleanup = modelMount(panel, ctx) ?? undefined;
    } else {
      panel.replaceChildren(h('div', { class: 'card soon' }, h('p', { class: 'soon__text' }, t('ui.model.soon'))));
    }
  }

  function unmountModel(): void {
    const cleanup = modelCleanup;
    modelCleanup = undefined;
    cleanup?.();
  }

  function costLine(): string {
    const client = getClient();
    if (!client) return t('ui.cost.free');
    const cvChars = Math.min(currentCvText(state.cvFile, state.cvText).length, MAX_CV_CHARS);
    const offerChars = Math.min(state.offerText.trim().length, MAX_OFFER_CHARS);
    const eur = estimateAnalysisCostEur(client, cvChars, offerChars);
    return t('ui.cost.estimate', { cost: formatEur(eur, getLang()) });
  }

  async function pickFile(file: File): Promise<void> {
    state.formError = undefined;
    const big = oversizeCv(file);
    if (big) {
      // Refused before any reading: no "reading" flash, nothing extracted.
      state.cvFile = big;
      refreshInput();
      return;
    }
    const entry: AppState['cvFile'] = { name: file.name, status: 'reading' };
    state.cvFile = entry;
    refreshInput();
    const loaded = await loadCvFile(file, deps.extractDocument);
    if (state.cvFile !== entry) return;
    state.cvFile = loaded;
    // An error raised while the file was being read (launch too early) is stale now.
    state.formError = undefined;
    refreshInput();
  }

  async function testKey(): Promise<void> {
    const client = getClient();
    if (!client) {
      state.keyStatus = { tone: 'err', msg: { key: 'ui.key.empty' } };
      refreshInput();
      return;
    }
    const key = state.key;
    state.keyStatus = { tone: 'busy', msg: { key: 'ui.key.testing' } };
    refreshInput();
    let status: AppState['keyStatus'];
    try {
      await client.probe();
      status = { tone: 'ok', msg: { key: 'ui.key.ok' } };
    } catch (e) {
      // Only the error kind is shown: server messages may echo request details.
      const kind = e instanceof AiError ? e.kind : 'network';
      status = { tone: 'err', msg: { key: `ui.key.error.${kind}` } };
    }
    if (state.key !== key) return;
    state.keyStatus = status;
    refreshInput();
  }

  // --- Validation and launch ---
  function resolveCv(): { doc: ExtractedDoc } | { error: Msg & { field?: string } } {
    return resolveCvInput(state.cvFile, state.cvText, { file: 'cv-file', text: 'cv-text' });
  }

  function resolveOffer(): { offer: Offer; titleOnly: boolean } | { error: Msg & { field?: string } } {
    const text = state.offerText.trim();
    if (isLinkPaste(text) || (!text && state.offerLink.trim())) {
      return { error: { key: 'ui.error.offerUrl', field: 'offer-text' } };
    }
    if (!text) return { error: { key: 'ui.error.noOffer', field: 'offer-text' } };
    const lang = detectLangConfident(text) ?? state.outLang;
    const titleOnly =
      !text.includes('\n') && text.length <= TITLE_MAX_CHARS && text.split(/\s+/).length <= TITLE_MAX_WORDS;
    return titleOnly ? { offer: { text: '', title: text, lang }, titleOnly } : { offer: { text, lang }, titleOnly };
  }

  function fail(error: Msg & { field?: string }): void {
    state.formError = error;
    refreshInput();
    if (error.field) root.querySelector<HTMLElement>(`#${error.field}`)?.focus();
  }

  function submit(): void {
    // A second click (or Enter) after the first launch must not start a second paid run.
    if (state.screen !== 'input') return;
    const cv = resolveCv();
    if ('error' in cv) return fail(cv.error);
    const offer = resolveOffer();
    if ('error' in offer) return fail(offer.error);
    state.formError = undefined;
    const kw = compareKeywords(offer.offer, cv.doc.text);
    const client = getClient();
    state.run = {
      cv: cv.doc,
      offer: offer.offer,
      hasKey: client !== undefined,
      titleOnly: offer.titleOnly,
      degraded: kw.degraded,
      missingLabels: kw.missingLabels,
      findings: [],
      roomErrors: [],
    };
    state.editorText = '';
    startRun(state.run, client);
  }

  function startRun(run: RunState, client: AiClient | undefined): void {
    abortRun();
    const token = ++runToken;
    const abort = new AbortController();
    runAbort = abort;
    view?.destroy?.();
    state.screen = 'running';
    historyBtn.disabled = true;
    const v = renderRunning(!client, restart);
    view = v;
    main.replaceChildren(v.el);
    v.destroy = () => {
      scene?.destroy();
      scene = undefined;
    };
    try {
      scene = deps.mountScene(v.sceneRoot);
    } catch {
      // No scene, no run: a blank running screen would leave the user stuck.
      focusHeading(v.heading);
      abortRun();
      v.showFailed(restart);
      return;
    }
    focusHeading(v.heading);

    const live = () => token === runToken;
    const emit = (e: PipelineEvent) => {
      if (!live()) return;
      scene?.handle(e);
      if (e.type === 'room_done' && e.room === 'reportScore') run.findings = e.result.findings;
      if (e.type === 'room_error') {
        if (e.room === 'writer') run.writerError = e.error.kind;
        else run.roomErrors.push(e.error.kind);
      }
      if (e.type === 'finished') {
        run.result = { score: e.score, before: e.before, cv: e.cv };
        state.editorText = e.cv;
        saveToHistory(run);
        v.showDone(() => show('results'));
        historyBtn.disabled = false;
      }
    };
    const ask = (qs: Parameters<RunningView['askQuestions']>[0]) => (live() ? v.askQuestions(qs) : Promise.resolve({}));

    Promise.resolve()
      .then(() =>
        deps.runPipeline(
          {
            cv: run.cv,
            offer: run.offer,
            client,
            outLang: state.outLang,
            minRoomMs: MIN_ROOM_MS,
            uiLang: getLang(),
            signal: abort.signal,
          },
          emit,
          ask,
        ),
      )
      .catch(() => undefined)
      .then(() => {
        if (live() && !run.result) v.showFailed(restart);
      });
  }

  function restart(): void {
    abortRun();
    runToken++;
    show('input');
  }

  function download(): void {
    exportMarkdown(state.editorText, 'ui.editor.confirmTodo');
  }

  /** The PDF flow: a confirmation while [À COMPLÉTER] items remain, then the safe rendered HTML. */
  function exportMarkdown(text: string, confirmKey: string): void {
    const n = countPlaceholders(text);
    if (n > 0 && !deps.confirm(t(confirmKey, { n }))) return;
    deps.exportPdf(renderMarkdown(text).outerHTML);
  }

  // --- Find missions (tab, screen 2 "titles", screen 3 "searching") ---
  let destroyed = false;
  let refineAbort: AbortController | undefined;
  let searchScene: SearchSceneLike | undefined;
  /** The extension block of the running search (panel and session), if an extension answered. */
  let extPanel: ExtensionPanel | undefined;
  let extSession: ExtensionSession | undefined;
  /** The run that set the source label resolver; only that run (or its screen) clears it. */
  let resolverOwner = 0;

  function freshOffersUi(): JobsState['offersUi'] {
    return { decisions: ['apply', 'consider', 'research', 'pass'], sort: 'score', expanded: [] };
  }

  function ensureJobs(): JobsState {
    if (state.jobs) return state.jobs;
    const profile = loadProfile(storage);
    if (profile.sourceIds.length === 0) profile.sourceIds = DEFAULT_SOURCES.filter((s) => s.freelance).map((s) => s.id);
    state.jobs = {
      profile,
      titlesSuggested: [],
      customSources: loadCustomSources(storage),
      listings: [],
      selected: [],
      dossiers: {},
      cvText: '',
      engineCheck: 'idle',
      titlesReady: false,
      refining: false,
      drafts: { title: '', siteLabel: '', siteUrl: '' },
      offersUi: freshOffersUi(),
    };
    return state.jobs;
  }

  /** Asks the local engine once, when the tab is first opened. Its absence is a status, not an error. */
  function checkEngine(): void {
    const j = ensureJobs();
    if (j.engineCheck !== 'idle') return;
    j.engineCheck = 'checking';
    refreshInput();
    Promise.resolve()
      .then(() => deps.detectEngine())
      .then(
        (info) => (info && info.sources.length > 0 ? { sources: info.sources.map((s) => ({ id: s.id, label: s.label })) } : undefined),
        () => undefined,
      )
      .then((engine) => {
        if (destroyed) return;
        j.engine = engine;
        j.engineCheck = 'done';
        refreshInput();
      });
  }

  function jobsContinue(): void {
    if (state.screen !== 'input') return;
    const j = ensureJobs();
    const cv = resolveCvInput(state.cvFile, state.cvText, { file: 'jcv-file', text: 'jcv-text' });
    if ('error' in cv) {
      j.formError = cv.error;
      refreshInput();
      if (cv.error.field) root.querySelector<HTMLElement>(`#${cv.error.field}`)?.focus();
      return;
    }
    j.formError = undefined;
    // Another CV: its titles are proposed again, from the saved (or default) titles, not from
    // the list built on the previous CV.
    const cvChanged = j.titlesReady && cv.doc.text !== j.cvText;
    if (cvChanged) j.titlesReady = false;
    j.cvText = cv.doc.text;
    j.cvDoc = cv.doc;
    if (!j.titlesReady) {
      // Profile titles ∪ titles inferred from the CV, all preselected, at most 10.
      const base = cvChanged ? loadProfile(storage).titles : j.profile.titles;
      const merged: string[] = [];
      for (const title of [...base, ...suggestTitles(j.cvText, state.outLang)]) {
        if (merged.length >= MAX_TITLES) break;
        if (!merged.some((m) => m.toLowerCase() === title.toLowerCase())) merged.push(title);
      }
      j.titlesSuggested = merged;
      j.profile.titles = [...merged];
      j.titlesReady = true;
    }
    show('titles');
  }

  function titlesView(): JobsTitlesView | undefined {
    return state.screen === 'titles' ? (view as JobsTitlesView) : undefined;
  }

  function buildTitles(): JobsTitlesView {
    return renderJobsTitles(state, {
      hasKey: () => getClient() !== undefined,
      refine: () => void refineTitles(),
      refineCost: () => {
        const client = getClient();
        const cvChars = state.jobs?.cvText.length ?? 0;
        return client ? t('ui.jobs.titles.refineCost', { cost: formatEur(estimateTitlesCostEur(client, cvChars), getLang()) }) : '';
      },
      saveCustomSources: (list) => saveCustomSources(storage, list),
      costLine: jobsCostLine,
      launch: startSearch,
      back: () => show('input'),
    });
  }

  async function refineTitles(): Promise<void> {
    const j = state.jobs;
    const client = getClient();
    if (!j || !client || j.refining) return;
    const ac = new AbortController();
    refineAbort = ac;
    j.refining = true;
    j.titlesMsg = { key: 'ui.jobs.titles.refining' };
    titlesView()?.update();
    try {
      const titles = await suggestTitlesWithAi(client, j.cvText, state.outLang, ac.signal);
      if (ac.signal.aborted) return;
      let added = 0;
      for (const title of titles) {
        if (j.titlesSuggested.length >= MAX_TITLES) break;
        if (j.titlesSuggested.some((x) => x.toLowerCase() === title.toLowerCase())) continue;
        j.titlesSuggested.push(title);
        j.profile.titles = j.titlesSuggested.filter((x) => x === title || j.profile.titles.includes(x));
        added++;
      }
      j.titlesMsg = { key: 'ui.jobs.titles.refined', vars: { n: added } };
    } catch {
      // Never blocking: the local proposals stay usable.
      if (!ac.signal.aborted) j.titlesMsg = { key: 'ui.jobs.titles.refineFailed' };
    } finally {
      if (refineAbort === ac) refineAbort = undefined;
      j.refining = false;
      if (!ac.signal.aborted) titlesView()?.update();
    }
  }

  /** Checked sources that will be pasted (not read by the engine): the only paid parsing. */
  function pasteSourceCount(j: JobsState): number {
    const engineIds = new Set(j.engine?.sources.map((s) => s.id) ?? []);
    const catalogue = jobsCatalogue(j);
    return j.profile.sourceIds.filter((id) => {
      const s = catalogue.find((x) => x.id === id);
      return s !== undefined && !(s.kind === 'engine' && engineIds.has(id));
    }).length;
  }

  function jobsCostLine(): string {
    const client = getClient();
    const j = state.jobs;
    if (!client || !j) return t('ui.jobs.cost.free');
    const r = estimateSearchCostRangeEur(client, { pasteSources: pasteSourceCount(j), listings: 0, reports: j.profile.maxReports, cvChars: j.cvText.length });
    return t('ui.jobs.cost.estimate', { typical: formatEur(r.typical, getLang()), max: formatEur(r.max, getLang()) });
  }

  function setResolver(token: number, catalogue: readonly LinkSource[]): void {
    resolverOwner = token;
    setSourceLabelResolver((id) => catalogue.find((s) => s.id === id)?.label);
  }

  function clearResolver(token: number): void {
    if (resolverOwner !== token) return;
    resolverOwner = 0;
    setSourceLabelResolver(undefined);
  }

  function summaryOf(result: SearchResult, catalogue: readonly LinkSource[], titles: string[]): SearchSummary {
    const find = (id: string) => catalogue.find((s) => s.id === id);
    return {
      count: result.listings.length,
      errors: result.sourceErrors.map((e) => ({
        label: find(e.sourceId)?.label ?? e.sourceId,
        reason: e.reason,
        href: sourceHref(find(e.sourceId), titles)?.href,
      })),
      skipped: result.pasteSkipped.map((id) => find(id)?.label ?? id),
      reportErrors: result.reportErrors.length,
    };
  }

  /** The "time left" line of a running search. An estimate from typical durations, never a promise. */
  function etaLine(r: EtaReading): string {
    if (r.done) return '';
    const seconds = Math.ceil(r.ms / 1000);
    const time =
      seconds < 5
        ? t('ui.jobs.eta.soon')
        : seconds < 60
          ? t('ui.jobs.eta.sec', { n: Math.ceil(seconds / 5) * 5 })
          : t('ui.jobs.eta.min', { m: Math.floor(seconds / 60), s: Math.floor((seconds % 60) / 10) * 10 });
    if (r.waiting) return t('ui.jobs.eta.waiting', { time });
    if (r.overrun && seconds < 5) return t('ui.jobs.eta.overrun');
    return t('ui.jobs.eta.remaining', { time });
  }

  function endExtension(): void {
    extSession?.cancel();
    extSession = undefined;
    extPanel?.destroy();
    extPanel = undefined;
  }

  /**
   * The extension block of the search screen, and the paste hook that goes with it.
   * Sources that the engine does not read get one tab each; the text of a tab, once read, is
   * handed to the orchestrator in place of a manual paste (same pipeline, same source label).
   * The manual paste panel stays available for every source the extension gave nothing for.
   */
  function startExtension(
    v: JobsSearchView,
    catalogue: readonly LinkSource[],
    chosen: string[],
    titles: string[],
    hasKey: boolean,
    runSignal: AbortSignal,
    live: () => boolean,
  ): { askPaste(source: LinkSource | undefined, id: string, titles: string[], signal: AbortSignal): Promise<string | null> } {
    const engineIds = new Set(state.jobs?.engine?.sources.map((s) => s.id) ?? []);
    const sources: ExtSource[] = [];
    for (const id of chosen) {
      const s = catalogue.find((x) => x.id === id);
      if (!s || (s.kind === 'engine' && engineIds.has(id)) || sources.some((x) => x.id === id)) continue;
      const target = sourceHref(s, titles);
      if (target) sources.push({ id, label: s.label, href: target.href, home: target.home });
    }
    const attachers = new Set<(s: ExtensionSession) => void>();
    // One click (or no action at all) lets the search go on without the remaining link sites.
    let skipAll = false;
    /** The user is working on the link sites: the search waits for them, no countdown. */
    let interacted = false;
    const touch = (): void => {
      interacted = true;
      v.stopAutoSkip();
    };

    if (sources.length > 0) {
      void Promise.resolve()
        .then(() => deps.extension.ping(runSignal))
        .catch(() => undefined)
        .then((info) => {
          if (!live() || runSignal.aborted) return;
          if (!info) {
            extPanel = mountExtensionHint(v.extRoot);
            return;
          }
          const session = new ExtensionSession({
            client: deps.extension,
            sources,
            countdownSeconds: deps.extensionCountdownSeconds,
            onChange: (snap) => extPanel?.update(snap),
          });
          extSession = session;
          extPanel = mountExtensionPanel(
            v.extRoot,
            { hasKey, granted: info.granted },
            {
              open: () => {
                touch();
                void session.openAll();
              },
              read: () => {
                touch();
                void session.readAll();
              },
              stop: () => session.stopReading(),
            },
          );
          extPanel.update(session.snapshot());
          for (const attach of attachers) attach(session);
        });
    }

    return {
      askPaste(source, id, titlesForSource, signal) {
        if (signal.aborted) return Promise.resolve(null);
        return new Promise<string | null>((resolve) => {
          const manual = new AbortController();
          let settled = false;
          const onAbort = (): void => manual.abort();
          const finish = (value: string | null): void => {
            if (settled) return;
            settled = true;
            attachers.delete(attach);
            signal.removeEventListener('abort', onAbort);
            resolve(value);
          };
          const attach = (session: ExtensionSession): void => {
            void session.waitForText(id, manual.signal).then((text) => {
              if (settled) return;
              manual.abort(); // closes the manual panel
              finish(text);
            });
          };
          signal.addEventListener('abort', onAbort, { once: true });
          attachers.add(attach);
          if (extSession) attach(extSession);
          if (skipAll) {
            // A text the extension already read still wins: its promise settles before this timer.
            setTimeout(() => finish(null), 0);
            return;
          }
          const options = {
            skipAll: () => {
              skipAll = true;
            },
            interacted: () => {
              interacted = true;
            },
            ...(interacted ? {} : { autoSkipSeconds: deps.pasteAutoSkipSeconds }),
          };
          void v.askPaste(source, id, titlesForSource, manual.signal, options).then((value) => {
            if (settled) return;
            extSession?.release(id); // dealt with by hand: the tab is not read for it
            finish(value);
          });
        });
      },
    };
  }

  /** "Confirm and start the search": the only way a search starts. */
  function startSearch(): void {
    // A second click (or a click on a detached button) never starts a second search.
    if (state.screen !== 'titles' || !state.jobs) return;
    const j = state.jobs;
    const catalogue = jobsCatalogue(j);
    const sourceIds = j.profile.sourceIds.filter((id) => catalogue.some((s) => s.id === id));
    const titles = j.profile.titles.filter((x) => j.titlesSuggested.includes(x));
    const refusal: Msg | undefined =
      titles.length === 0 ? { key: 'ui.jobs.error.noTitle' } : sourceIds.length === 0 ? { key: 'ui.jobs.error.noSource' } : undefined;
    j.launchMsg = refusal;
    if (refusal) {
      titlesView()?.update();
      return;
    }
    j.profile = validateProfile({ ...j.profile, titles, sourceIds });
    saveProfile(storage, j.profile);
    const profile = j.profile;
    const client = getClient();

    abortRun();
    abortReports();
    abortDossiers();
    // A new search starts from a clean slate: the dossiers (they hold the CV) are dropped now, and
    // the previous offers too, so a failed search never leads back to them (History → Back).
    j.dossiers = {};
    j.listings = [];
    j.selected = [];
    j.searchResult = undefined;
    const token = ++runToken;
    const abort = new AbortController();
    runAbort = abort;
    view?.destroy?.();
    refineAbort?.abort();
    state.screen = 'searching';
    historyBtn.disabled = true;
    const v = renderJobsSearch(restartSearch, client !== undefined);
    view = v;
    main.replaceChildren(v.el);
    setResolver(token, catalogue);
    const lateCtl = new AbortController();
    const engineIds = new Set(j.engine?.sources.map((x) => x.id) ?? []);
    const eta = new EtaTracker(
      {
        engineSources: profile.sourceIds.filter((id) => engineIds.has(id) && catalogue.find((x) => x.id === id)?.kind === 'engine').length,
        maxReports: profile.maxReports,
        hasKey: client !== undefined,
      },
      deps.now(),
    );
    v.setEta(() => etaLine(eta.read(deps.now())));
    let etaTimer: ReturnType<typeof setInterval> | undefined = setInterval(() => v.setEta(() => etaLine(eta.read(deps.now()))), 1000);
    const stopEta = (): void => {
      if (etaTimer !== undefined) clearInterval(etaTimer);
      etaTimer = undefined;
    };
    v.destroy = () => {
      stopEta();
      lateCtl.abort();
      v.closePaste();
      endExtension();
      searchScene?.destroy();
      searchScene = undefined;
      clearResolver(token);
    };
    const mountFresh = (): void => {
      try {
        searchScene = deps.mountSearchScene(v.sceneRoot);
      } catch {
        // The floor is decoration: the paste panel and the summary still work without it.
        searchScene = undefined;
      }
    };
    mountFresh();
    focusHeading(v.heading);
    const live = () => token === runToken;
    const ext = startExtension(v, catalogue, profile.sourceIds, profile.titles, client !== undefined, abort.signal, live);

    const emit = (e: SearchSceneEvent) => {
      if (!live()) return;
      eta.handle(e, deps.now());
      v.setEta(() => etaLine(eta.read(deps.now())));
      searchScene?.handle(e);
    };

    const showSummary = (result: SearchResult): void => {
      const late = result.pasteSkipped.map((id) => ({ id, label: catalogue.find((x) => x.id === id)?.label ?? id }));
      v.showSummary(
        { ...summaryOf(result, catalogue, profile.titles), late },
        { offers: result.listings.length > 0 ? () => show('offers') : undefined, restart: restartSearch, addLate: (id) => void addLate(result, id) },
      );
    };

    /** A site skipped during the search, pasted afterwards: its offers join the list (local scoring, no report). */
    async function addLate(result: SearchResult, id: string): Promise<void> {
      const source = catalogue.find((x) => x.id === id);
      const name = source?.label ?? id;
      const gone = (): boolean => !live() || lateCtl.signal.aborted || state.screen !== 'searching';
      v.setLateStatus(undefined);
      const text = await v.askLatePaste(source, id, profile.titles, lateCtl.signal);
      if (text === null || gone()) return;
      v.setLateStatus(() => t('ui.jobs.late.reading', { source: name }));
      let fresh: Listing[];
      try {
        if (client) fresh = await parsePastedResults(client, text, id, lateCtl.signal);
        else {
          const one = parseSingleOffer(text, id);
          fresh = one ? [one] : [];
        }
      } catch {
        if (!gone()) v.setLateStatus(() => t('ui.jobs.late.failed', { source: name }));
        return;
      }
      if (gone()) return;
      const known = new Set(result.listings.map((x) => x.listing.id));
      const added = dedupe([...result.listings.map((x) => x.listing), ...fresh]).filter((l) => !known.has(l.id));
      if (added.length > 0) {
        result.listings.push(...added.map((listing) => ({ listing, rule: scoreListing(listing, j.cvText, profile) })));
        // Same order as the orchestrator: score, then title by code unit.
        result.listings.sort((a, b) => b.rule.score - a.rule.score || (a.listing.title < b.listing.title ? -1 : a.listing.title > b.listing.title ? 1 : 0));
        result.pasteSkipped = result.pasteSkipped.filter((x) => x !== id);
        j.listings = result.listings;
        showSummary(result);
      }
      const n = added.length;
      v.setLateStatus(() => t(n > 0 ? 'ui.jobs.late.added' : 'ui.jobs.late.none', { source: name, n }));
    }

    Promise.resolve()
      .then(() =>
        deps.runSearch(
          {
            engine: j.engine ? { sources: j.engine.sources, run: deps.runEngineSearch } : undefined,
            client,
            askPaste: (id, signal) =>
              live() ? ext.askPaste(catalogue.find((s) => s.id === id), id, profile.titles, signal) : Promise.resolve(null),
            catalogue,
            minStepMs: MIN_STEP_MS,
            lang: state.outLang,
          },
          { profile, cvText: j.cvText },
          emit,
          abort.signal,
        ),
      )
      .then(
        (result) => {
          if (!live()) return;
          if (runAbort === abort) runAbort = undefined;
          endExtension();
          j.searchResult = result;
          j.listings = result.listings;
          j.selected = [];
          j.dossiers = {};
          j.offersUi = freshOffersUi();
          reportErrors.clear();
          // R12: a search is never written to storage (listings and reports stay in memory).
          stopEta();
          showSummary(result);
          historyBtn.disabled = false;
        },
        () => {
          if (!live()) return;
          if (runAbort === abort) runAbort = undefined;
          // No `done` follows a rejection: the floor is reset by hand (fresh, idle scene).
          endExtension();
          searchScene?.destroy();
          searchScene = undefined;
          mountFresh();
          stopEta();
          v.showFailed(restartSearch);
          historyBtn.disabled = false;
        },
      )
      .finally(() => clearResolver(token));
  }

  // --- Screen 4 (offers + choice) and the on-demand reports ---
  /** One request per listing id at most; every entry is aborted when the screen is left. */
  const reportAbort = new Map<string, AbortController>();
  const reportErrors = new Map<string, AiErrorKind>();

  function abortReports(): void {
    for (const ac of reportAbort.values()) ac.abort();
    reportAbort.clear();
  }

  function offersView(): JobsOffersView | undefined {
    return state.screen === 'offers' ? (view as JobsOffersView) : undefined;
  }

  function sourceName(id: string): string {
    const j = state.jobs;
    return (
      (j ? jobsCatalogue(j).find((s) => s.id === id)?.label ?? j.engine?.sources.find((s) => s.id === id)?.label : undefined) ??
      id
    );
  }

  function buildOffers(): JobsOffersView {
    return renderJobsOffers(state, {
      hasKey: () => getClient() !== undefined,
      sourceName,
      now: () => deps.now(),
      reportCost: () => {
        const client = getClient();
        if (!client) return '';
        const r = estimateReportCostEur(client, state.jobs?.cvText.length);
        return t('ui.jobs.offers.report.cost', { typical: formatEur(r.typical, getLang()), max: formatEur(r.max, getLang()) });
      },
      dossierCost: (n) => {
        const client = getClient();
        if (!client) return '';
        const r = estimateDossierCostRangeEur(client, n, state.jobs?.cvText.length);
        return t('ui.jobs.offers.dossierCost', { typical: formatEur(r.typical, getLang()), max: formatEur(r.max, getLang()), n });
      },
      isPending: (id) => reportAbort.has(id),
      reportError: (id) => reportErrors.get(id),
      generateReport: (id) => void generateReport(id),
      startDossiers,
      backToCriteria: () => show('titles'),
      newSearch: () => show('input'),
    });
  }

  async function generateReport(id: string): Promise<void> {
    const j = state.jobs;
    const client = getClient();
    const scored = j?.listings.find((s) => s.listing.id === id);
    // A second click, a missing key or a stored report never makes a second paid request.
    if (state.screen !== 'offers' || !j || !client || !scored || scored.report || reportAbort.has(id)) return;
    const ac = new AbortController();
    reportAbort.set(id, ac);
    reportErrors.delete(id);
    offersView()?.refreshReport(id);
    try {
      const text = await deps.buildReport(client, j.cvText, scored.listing, scored.rule, j.profile, state.outLang, ac.signal);
      if (ac.signal.aborted) return;
      scored.report = text;
    } catch (e) {
      if (ac.signal.aborted) return;
      // Only the kind is shown: server messages may echo request details.
      reportErrors.set(id, e instanceof AiError ? e.kind : 'bad_response');
    } finally {
      if (reportAbort.get(id) === ac) reportAbort.delete(id);
      if (!ac.signal.aborted) offersView()?.refreshReport(id);
    }
  }

  /** "Prepare the dossiers of the ticked offers": the only way to screen 6. Nothing is generated yet. */
  function startDossiers(): void {
    const j = state.jobs;
    if (state.screen !== 'offers' || !j || !getClient()) return;
    const ids = j.selected.filter((id) => j.listings.some((s) => s.listing.id === id));
    if (ids.length === 0) return;
    // Dossiers already set up for a ticked offer are kept (inputs, texts, edits); the others are dropped.
    j.dossiers = Object.fromEntries(ids.map((id) => [id, j.dossiers[id] ?? { status: 'idle' as const, inputs: { why: '', firstMove: '' } }]));
    show('dossiers');
  }

  // --- Screen 6: the dossiers, at most two offers at once, all cancelled when the screen is left ---
  const MAX_DOSSIERS_AT_ONCE = 2;
  const dossierRuns = new Map<string, AbortController>();
  let dossierQueue: string[] = [];

  function dossiersView(): JobsDossiersView | undefined {
    return state.screen === 'dossiers' ? (view as JobsDossiersView) : undefined;
  }

  function dossierPhase(id: string): DossierPhase {
    return dossierRuns.has(id) ? 'running' : dossierQueue.includes(id) ? 'queued' : 'idle';
  }

  /** The status an entry falls back to once it is no longer queued or running. */
  function settle(d: DossierState): void {
    const any = (d.cv !== undefined && !d.cvError) || (d.letter !== undefined && !d.letterError);
    d.status = any ? 'done' : d.cvError || d.letterError ? 'error' : 'idle';
  }

  function abortDossiers(): void {
    const ids = [...dossierRuns.keys(), ...dossierQueue];
    for (const ac of dossierRuns.values()) ac.abort();
    dossierRuns.clear();
    dossierQueue = [];
    for (const id of ids) {
      const d = state.jobs?.dossiers[id];
      if (d) settle(d);
    }
  }

  /** Queues one offer; a second click, a missing key or a complete dossier never queues it again. */
  function enqueueDossier(id: string): boolean {
    const j = state.jobs;
    const d = j?.dossiers[id];
    if (state.screen !== 'dossiers' || !j || !d || !getClient() || !j.selected.includes(id)) return false;
    if (!j.listings.some((s) => s.listing.id === id) || dossierPhase(id) !== 'idle' || dossierComplete(d)) return false;
    dossierQueue.push(id);
    d.status = 'pending';
    return true;
  }

  function pumpDossiers(): void {
    drainQueue(dossierQueue, () => dossierRuns.size, MAX_DOSSIERS_AT_ONCE, startDossier);
  }

  function prepareDossier(id: string): void {
    if (!enqueueDossier(id)) return;
    dossiersView()?.refresh(id);
    pumpDossiers();
  }

  function prepareAllDossiers(): void {
    const j = state.jobs;
    if (!j) return;
    const queued = j.listings.map((s) => s.listing.id).filter((id) => enqueueDossier(id));
    for (const id of queued) dossiersView()?.refresh(id);
    pumpDossiers();
  }

  const blank = (v: string | undefined): string | undefined => {
    const x = v?.trim();
    return x ? x : undefined;
  };

  /**
   * Starts one queued offer, synchronously: false (and the entry settled) when it can no longer
   * run (key gone, offer or entry gone), so drainQueue moves on to the next one at once.
   */
  function startDossier(id: string): boolean {
    const j = state.jobs;
    const d = j?.dossiers[id];
    const client = getClient();
    const listing = j?.listings.find((s) => s.listing.id === id)?.listing;
    if (!j || !d || !client || !listing) {
      if (d) settle(d);
      dossiersView()?.refresh(id);
      return false;
    }
    const ac = new AbortController();
    dossierRuns.set(id, ac);
    dossiersView()?.refresh(id);
    void runDossier(id, j, d, client, listing, ac);
    return true;
  }

  async function runDossier(id: string, j: JobsState, d: DossierState, client: AiClient, listing: Listing, ac: AbortController): Promise<void> {
    const cv = j.cvDoc ?? { text: j.cvText, pages: 0, hasText: j.cvText.trim() !== '' };
    // The existing output-language selector; untouched, the offer's own language.
    const outLang = state.outLangTouched ? state.outLang : listing.lang;
    const inputs = { why: blank(d.inputs.why), firstMove: blank(d.inputs.firstMove) };
    let result: Dossier | undefined;
    let failure: AiErrorKind | undefined;
    try {
      result = await deps.buildDossier(client, cv, listing, inputs, outLang, ac.signal);
    } catch (e) {
      failure = e instanceof AiError ? e.kind : 'bad_response';
    }
    // Left screen, new search, or another run of this offer: a late answer writes nothing.
    if (ac.signal.aborted || dossierRuns.get(id) !== ac || state.jobs !== j || j.dossiers[id] !== d) return;
    dossierRuns.delete(id);
    // A part already written (and possibly edited) is kept; only a missing part takes the new answer.
    for (const part of ['cv', 'letter'] as const) {
      const errKey = part === 'cv' ? 'cvError' : 'letterError';
      if (d[part] !== undefined && !d[errKey]) continue;
      const text = result?.[part];
      // No error and no text is not a dossier part: shown as an unexpected answer, never as ''.
      const err = failure ?? result?.[errKey] ?? (text && text.trim() ? undefined : 'bad_response');
      if (err) {
        d[part] = undefined;
        d[errKey] = err;
      } else {
        d[part] = text;
        d[errKey] = undefined;
      }
    }
    settle(d);
    dossiersView()?.refresh(id);
    pumpDossiers();
  }

  function buildDossiers(): JobsDossiersView {
    return renderJobsDossiers(state, {
      hasKey: () => getClient() !== undefined,
      cost: (n) => {
        const client = getClient();
        if (!client) return '';
        const r = estimateDossierCostRangeEur(client, n, state.jobs?.cvDoc?.text.length ?? state.jobs?.cvText.length);
        return t('ui.jobs.offers.dossierCost', { typical: formatEur(r.typical, getLang()), max: formatEur(r.max, getLang()), n });
      },
      phase: dossierPhase,
      prepare: prepareDossier,
      prepareAll: prepareAllDossiers,
      download: (id: string, part: DossierPart) => {
        const d = state.jobs?.dossiers[id];
        const text = part === 'cv' ? d?.cv : d?.letter;
        if (text === undefined) return;
        exportMarkdown(text, part === 'cv' ? 'ui.editor.confirmTodo' : 'ui.jobs.dossiers.confirmTodoLetter');
      },
      backToOffers: () => show('offers'),
      backToCriteria: () => show('titles'),
    });
  }

  /** Cancel (during the run) and Start over (after it): back to screen 2, choices kept. */
  function restartSearch(): void {
    abortRun();
    runToken++;
    show('titles');
  }

  // --- Language ---
  function switchLang(l: Lang): void {
    if (l === getLang()) return;
    setLang(l);
    relabelShell();
    if (state.screen === 'running') {
      (view as RunningView).relabel();
    } else if (state.screen === 'searching') {
      // The scene and the pending paste (with what was typed) are kept.
      (view as JobsSearchView).relabel();
      extPanel?.relabel();
    } else {
      if (!state.outLangTouched) state.outLang = defaultOutLang();
      show(state.screen, false);
    }
    root.querySelector<HTMLButtonElement>(`[data-lang="${l}"]`)?.focus();
  }

  /** The offer's language when it is clear, else the UI language. */
  function defaultOutLang(): Lang {
    const text = state.offerText.trim();
    return (text && detectLangConfident(text)) || getLang();
  }

  // A file dropped outside a drop zone would make the browser open it and leave
  // the page (losing the form). Drop zones handle their own events first.
  // Only file drags: text dragged into the CV/offer textareas must keep working.
  const blockFileNavigation = (e: DragEvent) => {
    if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) e.preventDefault();
  };
  window.addEventListener('dragover', blockFileNavigation);
  window.addEventListener('drop', blockFileNavigation);

  relabelShell();
  show('input', false);

  return {
    destroy() {
      window.removeEventListener('dragover', blockFileNavigation);
      window.removeEventListener('drop', blockFileNavigation);
      destroyed = true;
      refineAbort?.abort();
      abortReports();
      abortDossiers();
      abortRun();
      runToken++;
      view?.destroy?.();
      view = undefined;
      unmountModel();
      shell.remove();
    },
  };
}
