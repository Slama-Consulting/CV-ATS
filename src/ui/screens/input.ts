// Input screen: hero, feature tabs, and the analysis form (CV, offer, output
// language, API key, cost estimate, launch). Field edits update the state and
// refresh only the derived bits, so typing never loses focus.
import { t } from '../../i18n';
import type { Lang } from '../../types';
import { field, h } from '../dom';
import type { AppState, ScreenView, Tab } from '../state';
import { renderCvPicker } from './cvPicker';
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
  /** Runs the model screen's cleanup (tab left, screen rebuilt or destroyed). */
  unmountModel(): void;
  costLine(): string;
}

export interface InputView extends ScreenView {
  refresh(): void;
  setTab(tab: Tab): void;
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
  const picker = renderCvPicker({
    prefix: 'cv',
    host: state,
    hasKey: () => state.key.trim() !== '',
    pickFile: (f) => actions.pickFile(f),
    removeFile: () => actions.removeFile(),
    edited: () => actions.edited(),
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
      ...picker.nodes,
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
  // Enter in a single-line field or on a checkbox would submit the form implicitly
  // and start a paid run: only the Launch button (or Enter on a button) may launch.
  // Textareas keep Enter for new lines; buttons keep their own activation.
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    const target = e.target as Element | null;
    if (target instanceof HTMLTextAreaElement || target instanceof HTMLButtonElement) return;
    if (target instanceof HTMLInputElement && target.type === 'file') return; // opens the picker
    e.preventDefault();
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
    if (a && panelModel.hasChildNodes()) {
      // Leaving the tab: the model screen releases its listeners; its state lives on.
      actions.unmountModel();
      panelModel.replaceChildren();
    }
  }

  function refresh(): void {
    picker.refresh();
    outLang.value = state.outLang;
    // aria-live: rewrite only on change, or screen readers re-announce it on every keystroke.
    const costText = actions.costLine();
    if (cost.textContent !== costText) cost.textContent = costText;
    const err = state.formError;
    const errText = err ? t(err.key, err.vars) : '';
    if (formError.textContent !== errText) formError.textContent = errText;
    launch.textContent = t(state.key.trim() ? 'ui.launch.full' : 'ui.launch.partial');
    keyPanel.refresh();
  }

  setTab(state.tab);
  refresh();
  return { el, heading, refresh, setTab, destroy: () => actions.unmountModel() };
}
