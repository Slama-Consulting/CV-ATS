// Input screen: hero, feature tabs, and the analysis form (CV, offer, output
// language, API key, cost estimate, launch). Field edits update the state and
// refresh only the derived bits, so typing never loses focus.
import { t } from '../../i18n';
import type { Lang } from '../../types';
import { field, h } from '../dom';
import { renderHero3d } from '../hero3d';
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
  /** "Continue" of the jobs tab: checks the CV, then opens screen 2. */
  jobsContinue(): void;
}

const TABS: Tab[] = ['analyze', 'model', 'jobs'];

/** The engine line of the jobs tab: a status, never an error. */
function engineLine(state: AppState): string {
  const j = state.jobs;
  if (!j || j.engineCheck !== 'done') return t('ui.jobs.engine.checking');
  if (j.engine) return t('ui.jobs.engine.present', { sources: j.engine.sources.map((s) => s.label).join(', ') });
  return t('ui.jobs.engine.absent');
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
    renderHero3d(),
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
  const tabJobs = h(
    'button',
    { id: 'tab-jobs', type: 'button', role: 'tab', class: 'tab', 'aria-controls': 'panel-jobs' },
    t('ui.tabs.jobs'),
  );
  const tabButtons: Record<Tab, HTMLButtonElement> = { analyze: tabAnalyze, model: tabModel, jobs: tabJobs };
  const tablist = h('div', { class: 'tabs', role: 'tablist', 'aria-label': t('ui.tabs.label') }, tabAnalyze, tabModel, tabJobs);
  tabAnalyze.addEventListener('click', () => actions.selectTab('analyze'));
  tabModel.addEventListener('click', () => actions.selectTab('model'));
  tabJobs.addEventListener('click', () => actions.selectTab('jobs'));
  tablist.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const i = TABS.indexOf(state.tab);
    const n = TABS.length;
    const next: Tab =
      e.key === 'Home' ? TABS[0]! : e.key === 'End' ? TABS[n - 1]! : TABS[(i + (e.key === 'ArrowRight' ? 1 : n - 1)) % n]!;
    actions.selectTab(next);
    tabButtons[next].focus();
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
  const keyStep = keyPanel.el.querySelector('.step-num');
  const cost = h('p', { id: 'cost', class: 'cost', 'aria-live': 'polite' });
  const formError = h('p', { id: 'form-error', class: 'form-error', 'aria-live': 'assertive' });
  const launch = h('button', { id: 'launch', type: 'submit', class: 'btn btn--primary btn--wide' });
  const formFooter = h('div', { class: 'form-footer' }, cost, formError, launch);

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
    formFooter,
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

  // --- Jobs tab: the same CV (shared state), the same key panel (moved here), the engine line ---
  const jobsPicker = renderCvPicker({
    prefix: 'jcv',
    host: state,
    hasKey: () => state.key.trim() !== '',
    pickFile: (f) => actions.pickFile(f),
    removeFile: () => actions.removeFile(),
    edited: () => actions.edited(),
  });
  const engineStatus = h('p', { id: 'engine-status', class: 'note note--info engine-status', 'aria-live': 'polite' });
  const jobsError = h('p', { id: 'jobs-error', class: 'form-error', 'aria-live': 'assertive' });
  const jobsContinue = h(
    'button',
    { id: 'jobs-continue', type: 'button', class: 'btn btn--primary btn--wide', onclick: () => actions.jobsContinue() },
    t('ui.jobs.continue'),
  );
  const jobsKeySlot = h('div', { class: 'jobs-key' });
  // The key panel's own banner speaks of the analysis (ATS checks, rewrite): the jobs tab has its own note.
  const jobsNoKey = h('p', { id: 'jobs-no-key', class: 'note note--warn' }, t('ui.jobs.noKey'));
  const atsBanner = keyPanel.el.querySelector<HTMLElement>('#no-key-banner');
  function applyBanners(): void {
    const noKey = state.key.trim() === '';
    jobsNoKey.hidden = !noKey;
    if (atsBanner) atsBanner.hidden = !noKey || state.tab === 'jobs';
  }
  const panelJobs = h(
    'div',
    { id: 'panel-jobs', role: 'tabpanel', 'aria-labelledby': 'tab-jobs', class: 'tabpanel' },
    h(
      'div',
      { class: 'card form jobs-form' },
      h('p', { class: 'hint jobs-lead' }, t('ui.jobs.lead')),
      h(
        'fieldset',
        { class: 'form-step' },
        h('legend', { class: 'form-step__title' }, h('span', { class: 'step-num', 'aria-hidden': 'true' }, '1'), t('ui.cv.legend')),
        ...jobsPicker.nodes,
      ),
      jobsKeySlot,
      jobsNoKey,
      engineStatus,
      h('div', { class: 'form-footer' }, jobsError, jobsContinue),
    ),
  );

  const el = h(
    'div',
    { class: 'screen screen--input' },
    hero,
    h('div', { class: 'workspace' }, tablist, panelAnalyze, panelModel, panelJobs),
  );

  function setTab(tab: Tab): void {
    for (const k of TABS) {
      const on = k === tab;
      tabButtons[k].setAttribute('aria-selected', String(on));
      tabButtons[k].tabIndex = on ? 0 : -1;
    }
    panelAnalyze.hidden = tab !== 'analyze';
    panelModel.hidden = tab !== 'model';
    panelJobs.hidden = tab !== 'jobs';
    // One key panel, one key state: it moves to the tab that shows it.
    if (tab === 'jobs') {
      jobsKeySlot.appendChild(keyPanel.el);
      if (keyStep) keyStep.textContent = '2';
    } else if (keyPanel.el.parentNode !== form) {
      form.insertBefore(keyPanel.el, formFooter);
      if (keyStep) keyStep.textContent = '3';
    }
    applyBanners();
    if (tab === 'model' && !panelModel.hasChildNodes()) actions.mountModel(panelModel);
    if (tab !== 'model' && panelModel.hasChildNodes()) {
      // Leaving the tab: the model screen releases its listeners; its state lives on.
      actions.unmountModel();
      panelModel.replaceChildren();
    }
  }

  function refresh(): void {
    picker.refresh();
    jobsPicker.refresh();
    const line = engineLine(state);
    if (engineStatus.textContent !== line) engineStatus.textContent = line;
    const je = state.jobs?.formError;
    const jeText = je ? t(je.key, je.vars) : '';
    if (jobsError.textContent !== jeText) jobsError.textContent = jeText;
    outLang.value = state.outLang;
    // aria-live: rewrite only on change, or screen readers re-announce it on every keystroke.
    const costText = actions.costLine();
    if (cost.textContent !== costText) cost.textContent = costText;
    const err = state.formError;
    const errText = err ? t(err.key, err.vars) : '';
    if (formError.textContent !== errText) formError.textContent = errText;
    launch.textContent = t(state.key.trim() ? 'ui.launch.full' : 'ui.launch.partial');
    keyPanel.refresh();
    applyBanners();
  }

  setTab(state.tab);
  refresh();
  return { el, heading, refresh, setTab, destroy: () => actions.unmountModel() };
}
