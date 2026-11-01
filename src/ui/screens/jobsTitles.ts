// Screen 2 of "find missions": the titles to search (proposed from the CV, checkable,
// extendable), the criteria (contract, minimum rate, remote, zone), the sources and the
// cost line. Nothing starts here except the "Confirm and start" button.
// Titles and site names may come from the CV, the model or the user: textContent only.
import { t } from '../../i18n';
import { defaultProfile } from '../../search/profile';
import { DEFAULT_SOURCES, MAX_CUSTOM_SOURCES, validateCustomSource, type LinkSource } from '../../search/sources';
import type { RemoteScale, SearchProfile } from '../../search/types';
import { field, h } from '../dom';
import type { AppState, JobsState, Msg, ScreenView } from '../state';

export const MAX_TITLES = 10;
export const MAX_TITLE_CHARS = 60;
const MAX_ZONE_CHARS = 80;
const MAX_RATE = 10_000;

export type RemotePreset = 'strict' | 'default' | 'indifferent';

/** Remote presets: each one SETS the whole scale (1 to 5 per remote tier). */
export const REMOTE_PRESETS: Readonly<Record<RemotePreset, Readonly<RemoteScale>>> = Object.freeze({
  // Only full remote scores well.
  strict: Object.freeze({ full: 5, occasional: 4.5, days1to2: 2, partialUnknown: 1.5, days3: 1, days4plus: 1 }),
  // Partial remote accepted: the profile defaults.
  default: Object.freeze({ ...defaultProfile().remoteScale }),
  indifferent: Object.freeze({ full: 5, occasional: 5, days1to2: 5, partialUnknown: 5, days3: 5, days4plus: 5 }),
});

const PRESETS: RemotePreset[] = ['strict', 'default', 'indifferent'];

function presetOf(scale: RemoteScale): RemotePreset | 'custom' {
  const keys = Object.keys(REMOTE_PRESETS.default) as (keyof RemoteScale)[];
  return PRESETS.find((p) => keys.every((k) => REMOTE_PRESETS[p][k] === scale[k])) ?? 'custom';
}

export function jobsCatalogue(j: JobsState): LinkSource[] {
  return [...DEFAULT_SOURCES, ...j.customSources];
}

const sameTitle = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Adds a title to the list (checked). Returns the refusal, or undefined when added. */
export function addTitle(j: JobsState, raw: string): Msg | undefined {
  const title = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_CHARS).trim();
  if (!title) return { key: 'ui.jobs.titles.empty' };
  if (j.titlesSuggested.some((x) => sameTitle(x, title))) return { key: 'ui.jobs.titles.dup' };
  if (j.titlesSuggested.length >= MAX_TITLES) return { key: 'ui.jobs.titles.max' };
  j.titlesSuggested.push(title);
  setTitleChecked(j, title, true);
  return undefined;
}

/** Checked titles keep the order of the list. */
export function setTitleChecked(j: JobsState, title: string, on: boolean): void {
  j.profile.titles = j.titlesSuggested.filter((x) => (x === title ? on : j.profile.titles.includes(x)));
}

export function setSourceChecked(j: JobsState, id: string, on: boolean): void {
  j.profile.sourceIds = jobsCatalogue(j)
    .map((s) => s.id)
    .filter((x) => (x === id ? on : j.profile.sourceIds.includes(x)));
}

export interface JobsTitlesActions {
  hasKey(): boolean;
  /** "Refine with AI": the app calls the model, then refreshes this view. */
  refine(): void;
  /** Cost line of "Refine with AI" (only asked when a key is present). */
  refineCost(): string;
  saveCustomSources(list: LinkSource[]): void;
  costLine(): string;
  /** The only action that starts a search. */
  launch(): void;
  back(): void;
}

export interface JobsTitlesView extends ScreenView {
  /** Re-reads the state: title list, messages, cost line. */
  update(): void;
}

export function renderJobsTitles(state: AppState, actions: JobsTitlesActions): JobsTitlesView {
  const j = state.jobs!;
  const p: SearchProfile = j.profile;

  const heading = h('h1', { id: 'jobs-titles-heading', class: 'screen__title' }, t('ui.jobs.titles.heading'));
  const lead = h('p', { class: 'screen__lead' }, t('ui.jobs.titles.lead'));

  // --- Titles ---
  const titleList = h('ul', { id: 'jobs-titles', class: 'check-list' });
  const titlesNone = h('p', { class: 'hint' }, t('ui.jobs.titles.none'));
  const titlesMsg = h('p', { id: 'jobs-titles-msg', class: 'key-status', 'aria-live': 'polite' });
  const newTitle = h('input', {
    id: 'jobs-title-new',
    type: 'text',
    class: 'field',
    maxlength: MAX_TITLE_CHARS,
    autocomplete: 'off',
    value: j.drafts.title,
    oninput: () => {
      j.drafts.title = newTitle.value;
    },
  });
  const addBtn = h('button', { id: 'jobs-title-add', type: 'button', class: 'btn btn--ghost' }, t('ui.jobs.titles.addBtn'));
  const refineBtn = actions.hasKey()
    ? h(
        'button',
        { id: 'jobs-refine', type: 'button', class: 'btn btn--ghost', 'aria-describedby': 'jobs-refine-cost', onclick: () => actions.refine() },
        t('ui.jobs.titles.refine'),
      )
    : null;
  // A paid call: its cost is shown before the click.
  const refineRow = refineBtn
    ? h('div', { class: 'jobs-refine' }, refineBtn, h('p', { id: 'jobs-refine-cost', class: 'hint' }, actions.refineCost()))
    : null;

  function renderTitles(): void {
    titleList.replaceChildren(
      ...j.titlesSuggested.map((title, i) => {
        const id = `jobs-title-${i}`;
        const box = h('input', {
          id,
          type: 'checkbox',
          checked: p.titles.includes(title),
          onchange: () => {
            setTitleChecked(j, title, box.checked);
            refreshCost();
          },
        });
        const remove = h(
          'button',
          {
            type: 'button',
            class: 'btn btn--link jobs-title-remove',
            'aria-label': t('ui.jobs.titles.remove', { title }),
            onclick: () => {
              j.titlesSuggested = j.titlesSuggested.filter((x) => x !== title);
              setTitleChecked(j, title, false);
              j.titlesMsg = undefined;
              renderTitles();
              refreshMsgs();
              newTitle.focus();
            },
          },
          t('ui.jobs.titles.removeShort'),
        );
        return h('li', { class: 'check' }, box, h('label', { for: id }, title), remove);
      }),
    );
    titlesNone.hidden = j.titlesSuggested.length > 0;
  }

  addBtn.addEventListener('click', () => {
    const refusal = addTitle(j, newTitle.value);
    j.titlesMsg = refusal;
    if (!refusal) {
      newTitle.value = '';
      j.drafts.title = '';
      renderTitles();
    }
    refreshMsgs();
  });
  // Enter in the field adds the title (never launches anything).
  newTitle.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    addBtn.click();
  });

  const titlesSet = h(
    'fieldset',
    { class: 'form-step' },
    h('legend', { class: 'form-step__title' }, t('ui.jobs.titles.legend')),
    titlesNone,
    titleList,
    field('jobs-title-new', t('ui.jobs.titles.add'), h('div', { class: 'key-row' }, newTitle, addBtn), t('ui.jobs.titles.addHint')),
    refineRow,
    titlesMsg,
  );
  // field() wired aria-describedby on the row: move it to the input itself.
  const row = newTitle.parentElement!;
  row.removeAttribute('aria-describedby');
  newTitle.setAttribute('aria-describedby', 'jobs-title-new-hint');

  // --- Criteria ---
  const contract = h(
    'select',
    {
      id: 'jobs-contract',
      class: 'field field--select',
      onchange: () => {
        p.contract = contract.value as SearchProfile['contract'];
      },
    },
    ...(['freelance', 'cdi', 'any'] as const).map((c) => h('option', { value: c }, t(`ui.jobs.contract.${c}`))),
  );
  contract.value = p.contract;

  const rate = h('input', {
    id: 'jobs-rate',
    type: 'number',
    class: 'field',
    min: 0,
    max: MAX_RATE,
    step: 10,
    inputmode: 'numeric',
    value: String(p.minDailyRate),
    oninput: () => {
      const raw = rate.value.trim();
      const n = Number(raw);
      // An empty or unreadable field keeps the previous rate: never NaN in the profile.
      if (!raw || !Number.isFinite(n)) return;
      p.minDailyRate = Math.min(MAX_RATE, Math.max(0, Math.round(n)));
    },
    onchange: () => {
      rate.value = String(p.minDailyRate);
    },
  });

  const current = presetOf(p.remoteScale);
  const remote = h(
    'select',
    {
      id: 'jobs-remote',
      class: 'field field--select',
      onchange: () => {
        const v = remote.value as RemotePreset | 'custom';
        if (v !== 'custom') p.remoteScale = { ...REMOTE_PRESETS[v] };
      },
    },
    ...PRESETS.map((v) => h('option', { value: v }, t(`ui.jobs.remote.${v}`))),
    current === 'custom' ? h('option', { value: 'custom' }, t('ui.jobs.remote.custom')) : null,
  );
  remote.value = current;

  const zone = h('input', {
    id: 'jobs-zone',
    type: 'text',
    class: 'field',
    maxlength: MAX_ZONE_CHARS,
    autocomplete: 'off',
    value: p.zone,
    oninput: () => {
      p.zone = zone.value.slice(0, MAX_ZONE_CHARS);
    },
  });

  const criteria = h(
    'fieldset',
    { class: 'form-step' },
    h('legend', { class: 'form-step__title' }, t('ui.jobs.settings.legend')),
    h(
      'div',
      { class: 'jobs-grid' },
      field('jobs-contract', t('ui.jobs.contract.label'), contract),
      field('jobs-rate', t('ui.jobs.rate.label'), rate, t('ui.jobs.rate.hint')),
      field('jobs-remote', t('ui.jobs.remote.label'), remote, t('ui.jobs.remote.hint')),
      field('jobs-zone', t('ui.jobs.zone.label'), zone, t('ui.jobs.zone.hint')),
    ),
  );

  // --- Sources ---
  const sourceList = h('ul', { id: 'jobs-sources', class: 'check-list check-list--sources' });
  const engineIds = new Set(j.engine?.sources.map((s) => s.id) ?? []);

  function renderSources(): void {
    sourceList.replaceChildren(
      ...jobsCatalogue(j).map((s, i) => {
        const id = `jobs-src-${i}`;
        const box = h('input', {
          id,
          type: 'checkbox',
          checked: p.sourceIds.includes(s.id),
          'aria-describedby': `${id}-kind`,
          onchange: () => {
            setSourceChecked(j, s.id, box.checked);
            refreshCost();
          },
        });
        const automatic = s.kind === 'engine' && engineIds.has(s.id);
        return h(
          'li',
          { class: 'check' },
          box,
          h(
            'div',
            {},
            h('label', { for: id }, s.label),
            h('p', { id: `${id}-kind`, class: 'hint' }, t(automatic ? 'ui.jobs.sources.kindEngine' : 'ui.jobs.sources.kindLink')),
          ),
        );
      }),
    );
  }

  const siteLabel = h('input', {
    id: 'jobs-site-label',
    type: 'text',
    class: 'field',
    maxlength: 60,
    autocomplete: 'off',
    value: j.drafts.siteLabel,
    oninput: () => {
      j.drafts.siteLabel = siteLabel.value;
    },
  });
  const siteUrl = h('input', {
    id: 'jobs-site-url',
    type: 'url',
    class: 'field',
    inputmode: 'url',
    maxlength: 500,
    autocomplete: 'off',
    spellcheck: 'false',
    value: j.drafts.siteUrl,
    oninput: () => {
      j.drafts.siteUrl = siteUrl.value;
    },
  });
  const siteMsg = h('p', { id: 'jobs-site-msg', class: 'key-status', 'aria-live': 'polite' });
  const siteAdd = h('button', { id: 'jobs-site-add', type: 'button', class: 'btn btn--ghost' }, t('ui.jobs.site.add'));
  siteAdd.addEventListener('click', () => {
    const r = validateCustomSource(siteLabel.value, siteUrl.value);
    if (!r.ok) {
      j.siteMsg = { key: `ui.jobs.site.error.${r.reason}` };
    } else if (jobsCatalogue(j).some((s) => s.id === r.source.id)) {
      j.siteMsg = { key: 'ui.jobs.site.error.dup' };
    } else if (j.customSources.length >= MAX_CUSTOM_SOURCES) {
      j.siteMsg = { key: 'ui.jobs.site.error.max', vars: { max: MAX_CUSTOM_SOURCES } };
    } else {
      j.customSources = [...j.customSources, r.source];
      actions.saveCustomSources(j.customSources);
      setSourceChecked(j, r.source.id, true);
      j.siteMsg = { key: 'ui.jobs.site.added', vars: { label: r.source.label } };
      siteLabel.value = '';
      siteUrl.value = '';
      j.drafts.siteLabel = '';
      j.drafts.siteUrl = '';
      renderSources();
      refreshCost();
    }
    refreshMsgs();
  });
  for (const input of [siteLabel, siteUrl]) {
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      siteAdd.click();
    });
  }

  const sourcesSet = h(
    'fieldset',
    { class: 'form-step' },
    h('legend', { class: 'form-step__title' }, t('ui.jobs.sources.legend')),
    h('p', { class: 'hint' }, t('ui.jobs.sources.hint')),
    sourceList,
    h(
      'fieldset',
      { class: 'jobs-site' },
      h('legend', { class: 'label' }, t('ui.jobs.site.legend')),
      field('jobs-site-label', t('ui.jobs.site.label'), siteLabel),
      field('jobs-site-url', t('ui.jobs.site.url'), siteUrl, t('ui.jobs.site.urlHint')),
      siteAdd,
      siteMsg,
    ),
  );

  // --- Footer: cost, launch, back ---
  const cost = h('p', { id: 'jobs-cost', class: 'cost', 'aria-live': 'polite' });
  const launchMsg = h('p', { id: 'jobs-launch-msg', class: 'form-error', 'aria-live': 'assertive' });
  const launch = h(
    'button',
    { id: 'jobs-launch', type: 'button', class: 'btn btn--primary btn--wide', onclick: () => actions.launch() },
    t('ui.jobs.launch'),
  );
  const back = h('button', { id: 'jobs-back', type: 'button', class: 'btn btn--ghost', onclick: () => actions.back() }, t('ui.jobs.back'));

  const el = h(
    'section',
    { class: 'screen screen--jobs', 'aria-labelledby': 'jobs-titles-heading' },
    h('div', { class: 'screen__head' }, h('div', {}, heading, lead)),
    h(
      'div',
      { class: 'card form jobs-form' },
      titlesSet,
      criteria,
      sourcesSet,
      h('div', { class: 'form-footer' }, cost, launchMsg, h('div', { class: 'actions' }, launch, back)),
    ),
  );

  function msgText(m: Msg | undefined): string {
    return m ? t(m.key, m.vars) : '';
  }
  function setText(node: HTMLElement, text: string): void {
    // aria-live: rewrite only on change.
    if (node.textContent !== text) node.textContent = text;
  }
  function refreshCost(): void {
    setText(cost, actions.costLine());
  }
  function refreshMsgs(): void {
    setText(titlesMsg, msgText(j.titlesMsg));
    setText(siteMsg, msgText(j.siteMsg));
    setText(launchMsg, msgText(j.launchMsg));
    if (refineBtn) refineBtn.disabled = j.refining;
  }

  renderTitles();
  renderSources();
  refreshCost();
  refreshMsgs();

  return {
    el,
    heading,
    update() {
      renderTitles();
      refreshMsgs();
      refreshCost();
    },
  };
}
