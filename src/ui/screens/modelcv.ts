// Model-CV screen (Fonction 2): the user's CV, a model (built-in, or uploaded
// with a key), options, then a styled, editable, exportable result.
// Security: the model's answer never becomes HTML or CSS. The style is applied
// through allow-listed CSS variables (applyModelStyle); the CV is Markdown shown
// through the safe renderer. Nothing is sent without a key, and with a key only
// after the estimate is shown and "Send" is clicked.
// State lives per app (WeakMap on the AppContext), so a remount after a language
// or tab switch shows the same inputs, result and any run still in flight.
import { BUILTIN_MODELS, type BuiltinModel } from '../../ai/builtinModels';
import {
  analyzeModel as realAnalyzeModel,
  atsReadabilityWarning,
  estimateModelCostEur,
  restructureCv as realRestructureCv,
  type ModelStyle,
} from '../../ai/modelCv';
import { MAX_CV_CHARS, MAX_OFFER_CHARS } from '../../ai/untrusted';
import { reorderSections, textToMarkdown } from '../../core/cvMarkdown';
import { detectLangConfident } from '../../core/lang';
import { MAX_MODEL_PAGES, ModelFileError, type ModelFileErrorKind } from '../../core/modelFile';
import { getLang, t } from '../../i18n';
import { AiError, type Lang, type Offer } from '../../types';
import type { AppContext } from '../app';
import { currentCvText, formatEur, loadCvFile, oversizeCv, resolveCvInput } from '../cvInput';
import { field, focusHeading, h } from '../dom';
import { countPlaceholders, nestUnderPageHeading, renderMarkdown } from '../markdown';
import { applyModelStyle, styleVars } from '../modelStyle';
import type { CvFileState, Msg } from '../state';
import { renderCvPicker } from './cvPicker';

export interface ModelCvDeps {
  analyzeModel: typeof realAnalyzeModel;
  restructureCv: typeof realRestructureCv;
}

const UPLOAD = 'upload';
const IDS = { file: 'mcv-file', text: 'mcv-text' };

interface UploadState {
  name: string;
  status: 'reading' | 'ok' | 'error';
  images?: string[];
  error?: ModelFileErrorKind;
}

interface ModelResult {
  style: ModelStyle;
  markdown: string;
  local: boolean;
}

interface ModelState {
  cvFile?: CvFileState;
  cvText: string;
  choice: string;
  upload?: UploadState;
  outLang?: Lang;
  offerText: string;
  phase: 'idle' | 'confirm' | 'running';
  step?: 'analyzing' | 'writing';
  error?: Msg & { field?: string };
  result?: ModelResult;
  token: number;
  /** Set by the mounted view; cleared by its cleanup. */
  listener?: () => void;
}

const states = new WeakMap<AppContext, ModelState>();

function stateFor(ctx: AppContext): ModelState {
  let s = states.get(ctx);
  if (!s) {
    s = { cvText: '', choice: BUILTIN_MODELS[0].id, offerText: '', phase: 'idle', token: 0 };
    states.set(ctx, s);
  }
  return s;
}

function builtin(id: string): BuiltinModel | undefined {
  return BUILTIN_MODELS.find((m) => m.id === id);
}

function swatches(palette: string[]): HTMLElement {
  const row = h('span', { class: 'swatches', 'aria-hidden': 'true' });
  for (const c of palette.slice(0, 3)) {
    const dot = h('span', { class: 'swatch' });
    // Built-in palettes only (constants); set through the CSSOM, never as CSS text.
    if (/^#[0-9a-f]{6}$/i.test(c)) dot.style.setProperty('background-color', c);
    row.appendChild(dot);
  }
  return row;
}

export function mountModelCv(root: HTMLElement, ctx: AppContext, deps?: Partial<ModelCvDeps>): () => void {
  const d: ModelCvDeps = { analyzeModel: realAnalyzeModel, restructureCv: realRestructureCv, ...deps };
  const state = stateFor(ctx);
  const hasKey = ctx.getClient() !== undefined;
  // Without a key only built-in models exist: never keep a stale upload choice.
  if (!hasKey && state.choice === UPLOAD) state.choice = BUILTIN_MODELS[0].id;

  const outLangOf = (): Lang => state.outLang ?? ctx.getOutLang();

  // --- Head ---
  const heading = h('h2', { id: 'mcv-heading', class: 'card__title' }, t('ui.model.title'));
  const lead = h('p', { class: 'screen__lead' }, t('ui.model.lead'));

  // --- 1. CV ---
  const picker = renderCvPicker({
    prefix: 'mcv',
    host: state,
    hasKey: () => ctx.getClient() !== undefined,
    pickFile: (f) => void pickCv(f),
    removeFile: () => {
      state.cvFile = undefined;
      edited();
    },
    edited,
  });

  // --- 2. Model ---
  const cards: HTMLElement[] = [];
  function card(id: string, name: string, desc: string, palette?: string[]): HTMLElement {
    const input = h('input', {
      id: `mcv-model-${id}`,
      type: 'radio',
      name: 'mcv-model',
      value: id,
      class: 'model-card__radio',
      checked: state.choice === id,
      'aria-describedby': `mcv-model-${id}-desc`,
      onchange: () => {
        if (!input.checked) return;
        state.choice = id;
        state.error = undefined;
        invalidateConfirm();
        refresh();
      },
    });
    const el = h(
      'div',
      { class: 'model-card' },
      input,
      h(
        'label',
        { for: `mcv-model-${id}`, class: 'model-card__body' },
        h('span', { class: 'model-card__name' }, name, palette ? swatches(palette) : null),
        h('span', { id: `mcv-model-${id}-desc`, class: 'model-card__desc' }, desc),
      ),
    );
    cards.push(el);
    return el;
  }
  const grid = h('div', { class: 'model-grid' });
  for (const m of BUILTIN_MODELS) grid.appendChild(card(m.id, t(m.nameKey), t(m.descKey), m.style.palette));
  if (hasKey) grid.appendChild(card(UPLOAD, t('ui.model.upload.name'), t('ui.model.upload.desc')));

  let uploadBlock: HTMLElement | null = null;
  let uploadStatus: HTMLElement | null = null;
  if (hasKey) {
    const modelFile = h('input', {
      id: 'mcv-model-file',
      type: 'file',
      class: 'visually-hidden',
      accept: '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp',
      'aria-describedby': 'mcv-model-status mcv-model-privacy',
      onchange: () => {
        const f = modelFile.files?.[0];
        if (f) void pickModel(f);
        modelFile.value = '';
      },
    });
    uploadStatus = h('p', { id: 'mcv-model-status', class: 'file-status', 'aria-live': 'polite' });
    uploadBlock = h(
      'div',
      { class: 'model-upload' },
      modelFile,
      h('label', { for: 'mcv-model-file', class: 'btn btn--ghost' }, t('ui.model.upload.choose')),
      uploadStatus,
      h('p', { id: 'mcv-model-privacy', class: 'note note--info' }, t('ui.model.upload.privacy')),
    );
  }

  // --- 3. Options ---
  const outLang = h(
    'select',
    {
      id: 'mcv-out-lang',
      class: 'field field--select',
      onchange: () => {
        state.outLang = outLang.value as Lang;
        invalidateConfirm();
        refresh();
      },
    },
    h('option', { value: 'fr' }, t('ui.lang.fr')),
    h('option', { value: 'en' }, t('ui.lang.en')),
  );
  const offer = h('textarea', {
    id: 'mcv-offer',
    class: 'field field--area',
    rows: 4,
    value: state.offerText,
    oninput: () => {
      state.offerText = offer.value;
      invalidateConfirm();
      refresh();
    },
  });

  // --- Footer: cost, errors, run, confirm, progress ---
  const cost = h('p', { id: 'mcv-cost', class: 'cost', 'aria-live': 'polite' });
  const formError = h('p', { id: 'mcv-error', class: 'form-error', 'aria-live': 'assertive' });
  const runBtn = h('button', { id: 'mcv-run', type: 'submit', class: 'btn btn--primary btn--wide' });
  const confirmText = h('p', { id: 'mcv-confirm-text', class: 'confirm__text' });
  const sendBtn = h(
    'button',
    { id: 'mcv-send', type: 'button', class: 'btn btn--primary', onclick: () => void send() },
    t('ui.model.confirm.send'),
  );
  const cancelBtn = h(
    'button',
    { id: 'mcv-cancel', type: 'button', class: 'btn btn--ghost', onclick: () => cancel() },
    t('ui.model.confirm.cancel'),
  );
  const confirmBox = h(
    'div',
    { id: 'mcv-confirm', class: 'confirm note note--warn', role: 'group', 'aria-labelledby': 'mcv-confirm-title' },
    h('p', { id: 'mcv-confirm-title', class: 'confirm__title' }, t('ui.model.confirm.title')),
    confirmText,
    h('div', { class: 'actions' }, sendBtn, cancelBtn),
  );
  const progress = h('p', { id: 'mcv-progress', class: 'progress', role: 'status', 'aria-live': 'polite' });

  const form = h(
    'form',
    { id: 'mcv-form', class: 'card form', novalidate: true, 'aria-labelledby': 'mcv-heading' },
    h('div', { class: 'model-head' }, heading, lead),
    h(
      'fieldset',
      { class: 'form-step' },
      h('legend', { class: 'form-step__title' }, h('span', { class: 'step-num', 'aria-hidden': 'true' }, '1'), t('ui.model.cv.legend')),
      ...picker.nodes,
    ),
    h(
      'fieldset',
      { class: 'form-step' },
      h('legend', { class: 'form-step__title' }, h('span', { class: 'step-num', 'aria-hidden': 'true' }, '2'), t('ui.model.choose.legend')),
      grid,
      uploadBlock,
      hasKey ? null : h('p', { id: 'mcv-key-note', class: 'note note--info' }, t('ui.model.keyNote')),
    ),
    h(
      'fieldset',
      { class: 'form-step' },
      h('legend', { class: 'form-step__title' }, h('span', { class: 'step-num', 'aria-hidden': 'true' }, '3'), t('ui.model.options.legend')),
      field('mcv-out-lang', t('ui.model.outLang'), outLang),
      field('mcv-offer', t('ui.model.offer'), offer, t('ui.model.offerHint')),
    ),
    h('div', { class: 'form-footer' }, cost, formError, runBtn),
    confirmBox,
    progress,
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit();
  });

  const resultHost = h('div', { class: 'model-result-host' });
  root.replaceChildren(h('div', { class: 'model-screen' }, form, resultHost));

  // --- Behaviour ---
  /**
   * What the confirm box shows and what Send sends are ONE frozen object: the
   * payload and the estimate computed from it. Any input change while the box
   * is open closes it (announced in the status region), so the user can never
   * authorise one payload and send another.
   */
  interface Pending {
    cvText: string;
    choice: string;
    images: string[];
    offer?: Offer;
    lang: Lang;
    cost: string;
    fingerprint: string;
  }
  let pending: Pending | undefined;
  let notice: Msg | undefined;

  function fingerprint(cvText: string): string {
    const imgs = state.choice === UPLOAD ? (state.upload?.images ?? []) : [];
    return JSON.stringify([cvText, state.choice, imgs, state.offerText.trim(), outLangOf()]);
  }

  function invalidateConfirm(): void {
    if (state.phase !== 'confirm') return;
    state.phase = 'idle';
    pending = undefined;
    notice = { key: 'ui.model.confirm.reset' };
  }

  function edited(): void {
    if (state.error) state.error = undefined;
    invalidateConfirm();
    refresh();
  }

  async function pickCv(file: File): Promise<void> {
    state.error = undefined;
    invalidateConfirm();
    const big = oversizeCv(file);
    if (big) {
      state.cvFile = big;
      refresh();
      return;
    }
    const entry: CvFileState = { name: file.name, status: 'reading' };
    state.cvFile = entry;
    refresh();
    const loaded = await loadCvFile(file, (f) => ctx.extractDocument(f));
    if (state.cvFile !== entry) return;
    state.cvFile = loaded;
    state.error = undefined;
    state.listener?.();
  }

  async function pickModel(file: File): Promise<void> {
    const entry: UploadState = { name: file.name, status: 'reading' };
    state.upload = entry;
    state.error = undefined;
    invalidateConfirm();
    refresh();
    let next: UploadState;
    try {
      const images = await ctx.loadModelFile(file);
      next = { name: file.name, status: 'ok', images };
    } catch (e) {
      next = { name: file.name, status: 'error', error: e instanceof ModelFileError ? e.kind : 'failed' };
    }
    if (state.upload !== entry) return;
    state.upload = next;
    state.listener?.();
  }

  function imagesToSend(): number {
    if (state.choice !== UPLOAD) return 0;
    return state.upload?.images?.length ?? MAX_MODEL_PAGES;
  }

  function costOf(cvText: string, offerText: string, images: number): string | undefined {
    const client = ctx.getClient();
    if (!client) return undefined;
    const eur = estimateModelCostEur(client, {
      cvChars: Math.min(cvText.length, MAX_CV_CHARS),
      offerChars: Math.min(offerText.trim().length, MAX_OFFER_CHARS),
      images,
    });
    return formatEur(eur, getLang());
  }

  function estimate(): string | undefined {
    return costOf(currentCvText(state.cvFile, state.cvText), state.offerText, imagesToSend());
  }

  function fail(error: Msg & { field?: string }): void {
    state.error = error;
    refresh();
    if (error.field) root.querySelector<HTMLElement>(`#${error.field}`)?.focus();
  }

  /** Model images when the upload is chosen and ready; undefined when it cannot be sent. */
  function readyImages(): string[] | undefined {
    if (state.choice !== UPLOAD) return [];
    const u = state.upload;
    return u?.status === 'ok' && u.images?.length ? u.images : undefined;
  }

  function submit(): void {
    if (state.phase !== 'idle') return;
    notice = undefined;
    const cv = resolveCvInput(state.cvFile, state.cvText, IDS);
    if ('error' in cv) return fail(cv.error);
    if (state.choice === UPLOAD) {
      if (state.upload?.status === 'reading') return fail({ key: 'ui.model.error.modelReading', field: 'mcv-model-file' });
      if (!readyImages()) return fail({ key: 'ui.model.error.noModel', field: 'mcv-model-file' });
    }
    state.error = undefined;
    const client = ctx.getClient();
    if (!client) {
      // Local path: no network. Words unchanged, sections ordered like the model.
      const style = (builtin(state.choice) ?? BUILTIN_MODELS[0]).style;
      state.result = { style, markdown: reorderSections(textToMarkdown(cv.doc.text), style.sectionOrder), local: true };
      refresh();
      focusResult();
      return;
    }
    const images = readyImages() ?? [];
    pending = {
      cvText: cv.doc.text,
      choice: state.choice,
      images,
      offer: offerOf(),
      lang: outLangOf(),
      cost: costOf(cv.doc.text, state.offerText, images.length) ?? '',
      fingerprint: fingerprint(cv.doc.text),
    };
    state.phase = 'confirm';
    refresh();
    sendBtn.focus();
  }

  function cancel(): void {
    state.phase = 'idle';
    pending = undefined;
    refresh();
    runBtn.focus();
  }

  function offerOf(): Offer | undefined {
    const text = state.offerText.trim();
    if (!text) return undefined;
    return { text, lang: detectLangConfident(text) ?? outLangOf() };
  }

  async function send(): Promise<void> {
    const client = ctx.getClient();
    const p = pending;
    if (state.phase !== 'confirm' || !client || !p) return;
    // The live inputs must still be exactly what was estimated and confirmed.
    const cv = resolveCvInput(state.cvFile, state.cvText, IDS);
    const live = 'doc' in cv ? fingerprint(cv.doc.text) : '';
    const imagesOk = p.choice !== UPLOAD || (p.images.length > 0 && p.images === readyImages());
    if (live !== p.fingerprint || !imagesOk) {
      invalidateConfirm();
      refresh();
      return;
    }
    pending = undefined;
    const token = ++state.token;
    const uiLang = ctx.getUiLang();
    state.phase = 'running';
    state.error = undefined;
    const isLive = () => token === state.token;
    const notify = () => state.listener?.();
    try {
      let style: ModelStyle;
      if (p.choice === UPLOAD) {
        state.step = 'analyzing';
        notify();
        style = await d.analyzeModel(client, p.images, uiLang);
        if (!isLive()) return;
      } else {
        style = (builtin(p.choice) ?? BUILTIN_MODELS[0]).style;
      }
      state.step = 'writing';
      notify();
      const markdown = await d.restructureCv(client, p.cvText, style, p.offer, p.lang);
      if (!isLive()) return;
      state.result = { style, markdown, local: false };
      state.phase = 'idle';
      state.step = undefined;
      notify();
      if (state.listener) focusResult();
    } catch (e) {
      if (!isLive()) return;
      // Only the error kind is shown: server messages may echo request details.
      const kind = e instanceof AiError ? e.kind : 'bad_response';
      state.phase = 'idle';
      state.step = undefined;
      state.error = { key: `ui.key.error.${kind}` };
      notify();
    }
  }

  // --- Result ---
  let shown: ModelResult | undefined;

  function focusResult(): void {
    const hd = resultHost.querySelector<HTMLElement>('#mcv-result-heading');
    if (hd) focusHeading(hd);
  }

  function renderResult(): void {
    const r = state.result;
    shown = r;
    if (!r) {
      resultHost.replaceChildren();
      return;
    }
    const warning = atsReadabilityWarning(r.style, getLang());
    const count = h('p', { id: 'mcv-todo', class: 'chip chip--todo', 'aria-live': 'polite' });
    const preview = h('div', {
      id: 'mcv-preview',
      class: 'cv-sheet',
      role: 'region',
      'aria-label': t('ui.editor.preview'),
      tabindex: 0,
    });
    applyModelStyle(preview, r.style);
    const source = h('textarea', {
      id: 'mcv-editor',
      class: 'field field--area field--code',
      rows: 24,
      spellcheck: 'true',
      'aria-describedby': 'mcv-editor-hint',
      value: r.markdown,
    });
    const update = () => {
      const n = countPlaceholders(source.value);
      count.textContent = t('ui.editor.todo', { n });
      count.classList.toggle('is-clear', n === 0);
      preview.replaceChildren(nestUnderPageHeading(renderMarkdown(source.value)));
    };
    source.addEventListener('input', () => {
      r.markdown = source.value;
      update();
    });
    const download = () => {
      const n = countPlaceholders(r.markdown);
      if (n > 0 && !ctx.confirm(t('ui.editor.confirmTodo', { n }))) return;
      ctx.exportPdf(renderMarkdown(r.markdown).outerHTML, styleVars(r.style));
    };

    resultHost.replaceChildren(
      h(
        'section',
        { id: 'mcv-result', class: 'model-result', 'aria-labelledby': 'mcv-result-heading' },
        h(
          'div',
          { class: 'screen__head' },
          h('h2', { id: 'mcv-result-heading', class: 'screen__title' }, t('ui.model.result.title')),
          h('p', { class: 'note note--info' }, t('ui.model.result.approx')),
          r.local ? h('p', { class: 'note note--info' }, t('ui.model.result.local')) : null,
          warning ? h('p', { id: 'mcv-ats-warning', class: 'note note--warn ats-warning', role: 'note' }, warning) : null,
          h('p', { id: 'mcv-editor-hint', class: 'screen__lead' }, t('ui.editor.hint')),
          count,
        ),
        h(
          'div',
          { class: 'editor' },
          h(
            'div',
            { class: 'editor__source card' },
            h('label', { for: 'mcv-editor', class: 'label' }, t('ui.editor.source')),
            source,
          ),
          h(
            'div',
            { class: 'editor__preview' },
            h('p', { class: 'label', 'aria-hidden': 'true' }, t('ui.editor.preview')),
            r.style.columns === 2 ? h('p', { class: 'hint model-narrow-hint' }, t('ui.model.result.narrow')) : null,
            preview,
          ),
        ),
        h(
          'div',
          { class: 'actions actions--end' },
          h('button', { id: 'mcv-download', type: 'button', class: 'btn btn--primary', onclick: download }, t('ui.results.download')),
        ),
      ),
    );
    update();
  }

  // --- Refresh ---
  function uploadText(): { text: string; tone: '' | 'ok' | 'err' } {
    const u = state.upload;
    if (!u) return { text: '', tone: '' };
    if (u.status === 'reading') return { text: t('ui.model.upload.reading', { name: u.name }), tone: '' };
    if (u.status === 'error') return { text: t(`ui.model.upload.${u.error ?? 'failed'}`), tone: 'err' };
    return { text: t('ui.model.upload.loaded', { name: u.name, n: u.images?.length ?? 0 }), tone: 'ok' };
  }

  function refresh(): void {
    picker.refresh();
    for (const el of cards) {
      const input = el.querySelector('input')!;
      input.checked = input.value === state.choice;
    }
    if (uploadBlock && uploadStatus) {
      uploadBlock.hidden = state.choice !== UPLOAD;
      const u = uploadText();
      uploadStatus.textContent = u.text;
      uploadStatus.className = `file-status${u.tone ? ` file-status--${u.tone}` : ''}`;
    }
    outLang.value = outLangOf();
    const eur = estimate();
    const n = imagesToSend();
    cost.textContent = eur
      ? t(n ? 'ui.model.cost.estimateImages' : 'ui.model.cost.estimate', { cost: eur, n })
      : t('ui.model.cost.free');
    formError.textContent = state.error ? t(state.error.key, state.error.vars) : '';
    runBtn.textContent = t(hasKey ? 'ui.model.run.ai' : 'ui.model.run.local');
    runBtn.disabled = state.phase !== 'idle';
    confirmBox.hidden = state.phase !== 'confirm';
    if (pending) {
      const n = pending.images.length;
      confirmText.textContent = [
        t('ui.model.confirm.text', { cost: pending.cost }),
        n ? t('ui.model.confirm.image', { n }) : '',
      ]
        .filter(Boolean)
        .join(' ');
    }
    progress.textContent =
      state.phase === 'running' && state.step
        ? t(state.step === 'analyzing' ? 'ui.model.progress.analyzing' : 'ui.model.progress.writing')
        : notice && state.phase === 'idle'
          ? t(notice.key, notice.vars)
          : '';
    if (state.result !== shown) renderResult();
  }

  // A confirmation is a one-shot question to the current view: never restored.
  if (state.phase === 'confirm') state.phase = 'idle';
  state.listener = refresh;
  refresh();

  return () => {
    if (state.listener === refresh) state.listener = undefined;
  };
}
