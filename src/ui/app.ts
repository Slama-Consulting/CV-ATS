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
import { AiError, type ExtractedDoc, type Lang, type Offer } from '../types';
import { focusHeading, h } from './dom';
import { currentCvText, formatEur, loadCvFile, oversizeCv, resolveCvInput } from './cvInput';
import { countPlaceholders, renderMarkdown } from './markdown';
import { exportPdf } from './pdfExport';
import { addEntry, clearHistory, historyEnabled, loadHistory, offerLabel, removeEntry, setHistoryEnabled } from './history';
import { renderEditor } from './screens/editor';
import { renderHistory } from './screens/history';
import { renderInput, type InputView } from './screens/input';
import { renderResults } from './screens/results';
import { renderRunning, type RunningView } from './screens/running';
import { mountScene } from './screens/scene';
import type { AppState, Msg, RunState, Screen, ScreenView, Tab } from './state';

export interface SceneLike {
  handle(e: PipelineEvent): void;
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
export const MIN_ROOM_MS = 1500;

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

function defaultDeps(): AppDeps {
  return {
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
  const deps: AppDeps = { ...defaultDeps(), ...partial };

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
    state.screen = screen;
    view = build(screen);
    historyBtn.disabled = screen === 'running';
    main.replaceChildren(view.el);
    if (focus) focusHeading(view.heading);
  }

  // --- History (this browser only) ---
  const storage = () => deps.storage();
  /** Where "Back" returns to. */
  let cameFrom: Screen = 'input';

  function openHistory(): void {
    // A paid run in progress is never interrupted by a stray click.
    if (historyBtn.disabled) return;
    if (state.screen !== 'history') cameFrom = state.screen;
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
    return renderHistory(loadHistory(storage), historyEnabled(storage), {
      open: openEntry,
      remove: (id) => {
        removeEntry(storage, id);
        refresh();
      },
      clearAll: () => {
        if (deps.confirm(t('ui.history.clearConfirm'))) {
          clearHistory(storage);
          refresh();
        }
      },
      setEnabled: (on) => {
        setHistoryEnabled(storage, on);
        refresh();
      },
      back: () => show((cameFrom === 'results' || cameFrom === 'editor') && state.run?.result ? cameFrom : 'input'),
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
    throw new Error(`screen ${screen} is built by startRun`);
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
        refreshInput();
      },
      setOutLang: (l) => {
        state.outLang = l;
        state.outLangTouched = true;
      },
      submit,
      selectTab,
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
    const n = countPlaceholders(state.editorText);
    if (n > 0 && !deps.confirm(t('ui.editor.confirmTodo', { n }))) return;
    deps.exportPdf(renderMarkdown(state.editorText).outerHTML);
  }

  // --- Language ---
  function switchLang(l: Lang): void {
    if (l === getLang()) return;
    setLang(l);
    relabelShell();
    if (state.screen === 'running') {
      (view as RunningView).relabel();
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
      abortRun();
      runToken++;
      view?.destroy?.();
      view = undefined;
      unmountModel();
      shell.remove();
    },
  };
}
