// Input screen: hero, feature tabs, and the analysis form (CV, offer, output
// language, API key, cost estimate, launch). Field edits update the state and
// refresh only the derived bits, so typing never loses focus.
import { MAX_PAGES } from '../../core/extract';
import { t } from '../../i18n';
import type { Lang } from '../../types';
import { h } from '../dom';
import type { AppState, ScreenView, Tab } from '../state';
import { renderKeyPanel, type KeyActions } from './key';

export interface InputActions extends KeyActions {
  pickFile(file: File): void;
  removeFile(): void;
  /** A text field changed (state already updated). */
  edited(): void;
  setOutLang(lang: Lang): void;
  submit(): void;
  selectTab(tab: Tab): void;
  /** Fills the model-CV tab panel (registered screen or "coming soon"). */
  mountModel(panel: HTMLElement): void;
  costLine(): string;
}

export interface InputView extends ScreenView {
  refresh(): void;
  setTab(tab: Tab): void;
}

function cvStatus(state: AppState): { text: string; tone: '' | 'ok' | 'err' } {
  const f = state.cvFile;
  if (!f) return { text: '', tone: '' };
  if (f.status === 'reading') return { text: t('ui.cv.reading', { name: f.name }), tone: '' };
  if (f.status === 'error') {
    if (f.error === 'too_long') return { text: t('ui.cv.tooLong', { pages: f.pages ?? '?', max: MAX_PAGES }), tone: 'err' };
    if (f.error === 'unsupported') return { text: t('ui.cv.unsupported'), tone: 'err' };
    return { text: t('ui.cv.failed'), tone: 'err' };
  }
  if (f.doc && !f.doc.hasText) {
    return { text: t(state.key.trim() ? 'ui.cv.scannedKey' : 'ui.cv.scanned'), tone: 'err' };
  }
  return { text: t('ui.cv.loaded', { name: f.name, pages: f.doc?.pages ?? 1 }), tone: 'ok' };
}

function field(
  id: string,
  label: string,
  control: HTMLElement,
  hint?: string,
): HTMLElement {
  if (hint) control.setAttribute('aria-describedby', `${id}-hint`);
  return h(
    'div',
    { class: 'field-group' },
    h('label', { for: id, class: 'label' }, label),
    control,
    hint ? h('p', { id: `${id}-hint`, class: 'hint' }, hint) : null,
  );
}

export function renderInput(state: AppState, actions: InputActions): InputView {
  // --- Hero ---
  const heading = h('h1', { id: 'input-heading', class: 'hero__title' }, t('ui.hero.title'));
  const hero = h(
    'section',
    { class: 'hero', 'aria-labelledby': 'input-heading' },
    h(
      'div',
      { class: 'hero__text' },
      h('p', { class: 'hero__eyebrow' }, t('ui.hero.eyebrow')),
      heading,
      h('p', { class: 'hero__lead' }, t('ui.hero.points')),
      h('p', { class: 'hero__honesty' }, t('app.tagline')),
    ),
    h(
      'div',
      { class: 'hero__art', 'aria-hidden': 'true' },
      h('div', { class: 'paper paper--3' }),
      h('div', { class: 'paper paper--2' }),
      h(
        'div',
        { class: 'paper paper--1' },
        h('span', { class: 'paper__line paper__line--title' }),
        h('span', { class: 'paper__line' }),
        h('span', { class: 'paper__line paper__line--short' }),
        h('span', { class: 'paper__line' }),
        h('span', { class: 'paper__stamp' }),
      ),
    ),
  );

  // --- Tabs ---
  const tabAnalyze = h(
    'button',
    { id: 'tab-analyze', type: 'button', role: 'tab', class: 'tab', 'aria-controls': 'panel-analyze' },
    t('ui.tabs.analyze'),
  );
  const tabModel = h(
    'button',
    { id: 'tab-model', type: 'button', role: 'tab', class: 'tab', 'aria-controls': 'panel-model' },
    t('ui.tabs.model'),
  );
  const tablist = h('div', { class: 'tabs', role: 'tablist', 'aria-label': t('ui.tabs.label') }, tabAnalyze, tabModel);
  tabAnalyze.addEventListener('click', () => actions.selectTab('analyze'));
  tabModel.addEventListener('click', () => actions.selectTab('model'));
  tablist.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const next: Tab = e.key === 'Home' ? 'analyze' : e.key === 'End' ? 'model' : state.tab === 'analyze' ? 'model' : 'analyze';
    actions.selectTab(next);
    (next === 'analyze' ? tabAnalyze : tabModel).focus();
  });

  // --- CV ---
  const fileInput = h('input', {
    id: 'cv-file',
    type: 'file',
    class: 'visually-hidden',
    accept: '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'aria-describedby': 'cv-drop-hint cv-status',
    onchange: () => {
      const f = fileInput.files?.[0];
      if (f) actions.pickFile(f);
      fileInput.value = '';
    },
  });
  const drop = h(
    'label',
    { for: 'cv-file', class: 'dropzone' },
    h('span', { class: 'dropzone__icon', 'aria-hidden': 'true' }),
    h('span', { class: 'dropzone__title' }, t('ui.cv.drop')),
    h('span', { id: 'cv-drop-hint', class: 'dropzone__hint' }, t('ui.cv.dropHint')),
    h('span', { class: 'btn btn--ghost dropzone__btn', 'aria-hidden': 'true' }, t('ui.cv.choose')),
  );
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('is-over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-over');
    const f = e.dataTransfer?.files?.[0];
    if (f) actions.pickFile(f);
  });
  const cvStatusEl = h('p', { id: 'cv-status', class: 'file-status', 'aria-live': 'polite' });
  const removeBtn = h(
    'button',
    { id: 'cv-remove', type: 'button', class: 'btn btn--link', onclick: () => actions.removeFile() },
    t('ui.cv.remove'),
  );
  const cvText = h('textarea', {
    id: 'cv-text',
    class: 'field field--area',
    rows: 6,
    value: state.cvText,
    oninput: () => {
      state.cvText = cvText.value;
      actions.edited();
    },
  });

  // --- Offer ---
  const offerText = h('textarea', {
    id: 'offer-text',
    class: 'field field--area',
    rows: 6,
    value: state.offerText,
    oninput: () => {
      state.offerText = offerText.value;
      actions.edited();
    },
  });
  const offerLink = h('input', {
    id: 'offer-link',
    type: 'url',
    class: 'field',
    inputmode: 'url',
    autocomplete: 'off',
    value: state.offerLink,
    oninput: () => {
      state.offerLink = offerLink.value;
      actions.edited();
    },
  });
  const outLang = h(
    'select',
    { id: 'out-lang', class: 'field field--select', onchange: () => actions.setOutLang(outLang.value as Lang) },
    h('option', { value: 'fr' }, t('ui.lang.fr')),
    h('option', { value: 'en' }, t('ui.lang.en')),
  );

  const keyPanel = renderKeyPanel(state, actions);
  const cost = h('p', { id: 'cost', class: 'cost', 'aria-live': 'polite' });
  const formError = h('p', { id: 'form-error', class: 'form-error', 'aria-live': 'assertive' });
  const launch = h('button', { id: 'launch', type: 'submit', class: 'btn btn--primary btn--wide' });

  const form = h(
    'form',
    { id: 'analyze-form', class: 'card form', novalidate: true },
    h(
      'fieldset',
      { class: 'form-step' },
      h('legend', { class: 'form-step__title' }, h('span', { class: 'step-num', 'aria-hidden': 'true' }, '1'), t('ui.cv.legend')),
      fileInput,
      drop,
      h('div', { class: 'file-row' }, cvStatusEl, removeBtn),
      h('p', { class: 'divider' }, h('span', {}, t('ui.cv.or'))),
      field('cv-text', t('ui.cv.paste'), cvText, t('ui.cv.pasteHint')),
    ),
    h(
      'fieldset',
      { class: 'form-step' },
      h('legend', { class: 'form-step__title' }, h('span', { class: 'step-num', 'aria-hidden': 'true' }, '2'), t('ui.offer.legend')),
      field('offer-text', t('ui.offer.text'), offerText, t('ui.offer.textHint')),
      field('offer-link', t('ui.offer.link'), offerLink, t('ui.offer.linkHint')),
      field('out-lang', t('ui.outLang.label'), outLang, t('ui.outLang.hint')),
    ),
    keyPanel.el,
    h('div', { class: 'form-footer' }, cost, formError, launch),
  );
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    actions.submit();
  });

  const panelAnalyze = h(
    'div',
    { id: 'panel-analyze', role: 'tabpanel', 'aria-labelledby': 'tab-analyze', class: 'tabpanel' },
    form,
  );
  const panelModel = h('div', {
    id: 'panel-model',
    role: 'tabpanel',
    'aria-labelledby': 'tab-model',
    class: 'tabpanel',
    tabindex: 0,
  });

  const el = h('div', { class: 'screen screen--input' }, hero, h('div', { class: 'workspace' }, tablist, panelAnalyze, panelModel));

  function setTab(tab: Tab): void {
    const a = tab === 'analyze';
    tabAnalyze.setAttribute('aria-selected', String(a));
    tabModel.setAttribute('aria-selected', String(!a));
    tabAnalyze.tabIndex = a ? 0 : -1;
    tabModel.tabIndex = a ? -1 : 0;
    panelAnalyze.hidden = !a;
    panelModel.hidden = a;
    if (!a && !panelModel.hasChildNodes()) actions.mountModel(panelModel);
  }

  function refresh(): void {
    const s = cvStatus(state);
    cvStatusEl.textContent = s.text;
    cvStatusEl.className = `file-status${s.tone ? ` file-status--${s.tone}` : ''}`;
    removeBtn.hidden = !state.cvFile || state.cvFile.status === 'reading';
    outLang.value = state.outLang;
    cost.textContent = actions.costLine();
    const err = state.formError;
    formError.textContent = err ? t(err.key, err.vars) : '';
    launch.textContent = t(state.key.trim() ? 'ui.launch.full' : 'ui.launch.partial');
    keyPanel.refresh();
  }

  setTab(state.tab);
  refresh();
  return { el, heading, refresh, setTab };
}
