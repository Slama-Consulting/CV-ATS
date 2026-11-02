// Screen 6 of "find missions": one dossier per chosen offer (the ticked ones still in the list,
// in list order). Per offer: two optional fields (plans and motivation, never past experience),
// a "Prepare" button with its cost, then the tailored CV and the letter, each in a Markdown
// editor with its safe live preview, its [À COMPLÉTER] counter and a PDF export. Nothing is sent.
// This screen never calls the model: the app does (queue, at most two offers at once, abort when
// the screen is left) and calls `refresh(id)` when an offer changes.
// Listing and model text are untrusted: textContent only, Markdown through renderMarkdown.
// Listing ids never go into selectors or element ids (the list index does).
import { getLang, t } from '../../i18n';
import { MAX_INPUT_CHARS, MAX_LETTER_WORDS, MIN_LETTER_WORDS, letterWordCount } from '../../dossier/letter';
import type { ScoredListing } from '../../search/types';
import { h } from '../dom';
import type { AppState, DossierState, ScreenView } from '../state';
import { markdownEditor } from './editor';

export type DossierPart = 'cv' | 'letter';
/** Where an offer stands in the app's queue. */
export type DossierPhase = 'idle' | 'queued' | 'running';

export interface JobsDossiersActions {
  hasKey(): boolean;
  /** The cost line of `n` dossiers (only asked with a key and n > 0). */
  cost(n: number): string;
  phase(id: string): DossierPhase;
  /** Queues one offer (also the retry of a failed part). */
  prepare(id: string): void;
  /** Queues every offer that still has something to write. */
  prepareAll(): void;
  download(id: string, part: DossierPart): void;
  backToOffers(): void;
  backToCriteria(): void;
}

export interface JobsDossiersView extends ScreenView {
  /** Redraws one offer (status, results) and the top progress line; an unknown id only the latter. */
  refresh(id: string): void;
}

const PARTS: readonly DossierPart[] = ['cv', 'letter'];

/** Both parts written, no error left: nothing more to generate. */
export function dossierComplete(d: DossierState): boolean {
  return d.status === 'done' && !d.cvError && !d.letterError;
}

function hasPart(d: DossierState, part: DossierPart): boolean {
  return part === 'cv' ? d.cv !== undefined && !d.cvError : d.letter !== undefined && !d.letterError;
}

function scoreText(score: number): string {
  const n = new Intl.NumberFormat(getLang() === 'fr' ? 'fr-FR' : 'en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(score);
  return t('ui.jobs.offers.score', { score: n });
}

export function renderJobsDossiers(state: AppState, actions: JobsDossiersActions): JobsDossiersView {
  const j = state.jobs!;
  const chosen: { s: ScoredListing; index: number; d: DossierState }[] = [];
  j.listings.forEach((s, index) => {
    const id = s.listing.id;
    if (!j.selected.includes(id)) return;
    const d = (j.dossiers[id] ??= { status: 'idle', inputs: { why: '', firstMove: '' } });
    chosen.push({ s, index, d });
  });

  const heading = h('h1', { id: 'jobs-dossiers-heading', class: 'screen__title' }, t('ui.jobs.dossiers.heading'));
  const lead = h('p', { id: 'jobs-dossiers-lead', class: 'screen__lead' }, t('ui.jobs.dossiers.lead'));
  const nav = h(
    'div',
    { class: 'actions' },
    h('button', { id: 'jobs-dossiers-back', type: 'button', class: 'btn btn--ghost', onclick: () => actions.backToOffers() }, t('ui.jobs.dossiers.back')),
    h('button', { id: 'jobs-dossiers-criteria', type: 'button', class: 'btn btn--ghost', onclick: () => actions.backToCriteria() }, t('ui.jobs.dossiers.criteria')),
  );
  const el = h('section', { class: 'screen screen--dossiers', 'aria-labelledby': 'jobs-dossiers-heading' }, h('div', { class: 'screen__head' }, h('div', {}, heading, lead)));

  if (chosen.length === 0) {
    el.append(h('div', { id: 'jobs-dossiers-none', class: 'card' }, h('p', {}, t('ui.jobs.dossiers.none'))), nav);
    return { el, heading, refresh: () => undefined };
  }

  // --- Top bar: progress, cost of what is left, "Prepare all" ---
  const progress = h('p', { id: 'jobs-dossiers-progress', class: 'dossiers-bar__progress', role: 'status', 'aria-live': 'polite', tabindex: -1 });
  const topCost = h('p', { id: 'jobs-dossiers-cost', class: 'hint' });
  const all = h(
    'button',
    {
      id: 'jobs-dossiers-all',
      type: 'button',
      class: 'btn btn--primary',
      'aria-describedby': 'jobs-dossiers-cost',
      onclick: () => {
        // Defense in depth: disabled in these cases, a forced click does nothing either.
        if (!actions.hasKey() || todo().length === 0) return;
        progress.focus();
        actions.prepareAll();
      },
    },
    t('ui.jobs.dossiers.prepareAll'),
  );
  const bar = h('div', { class: 'card dossiers-bar' }, progress, topCost, all);

  /** Offers with something left to write and not already queued or running. */
  function todo(): string[] {
    return chosen.filter((c) => !dossierComplete(c.d) && actions.phase(c.s.listing.id) === 'idle').map((c) => c.s.listing.id);
  }

  function refreshTop(): void {
    const n = chosen.length;
    const ready = chosen.filter((c) => dossierComplete(c.d)).length;
    const busy = chosen.filter((c) => actions.phase(c.s.listing.id) !== 'idle').length;
    const text = busy > 0 ? t('ui.jobs.dossiers.progressBusy', { done: ready, n, busy }) : t('ui.jobs.dossiers.progress', { done: ready, n });
    if (progress.textContent !== text) progress.textContent = text;
    const left = todo().length;
    const hasKey = actions.hasKey();
    topCost.textContent = !hasKey ? t('ui.jobs.dossiers.needKey') : left > 0 ? actions.cost(left) : t('ui.jobs.dossiers.nothingLeft');
    all.disabled = !hasKey || left === 0;
  }

  // --- One section per offer ---
  interface Sec {
    d: DossierState;
    id: string;
    p: string;
    title: string;
    inputs: HTMLElement;
    region: HTMLElement;
    status: HTMLElement;
    /** Rebuilt on every change: Prepare, or the heading, the errors and the retry box. */
    top: HTMLElement;
    /** Holds the tabs and editors, built once (see syncDocs). */
    docsHost: HTMLElement;
    docs?: { panels: Map<DossierPart, { el: HTMLElement; present?: boolean }> };
  }
  const secs = new Map<string, Sec>();

  function inputField(sec: { d: DossierState; p: string }, kind: 'why' | 'move', hintId: string): HTMLElement {
    const key = kind === 'why' ? 'why' : 'firstMove';
    const id = `${sec.p}-${kind}`;
    const countId = `${id}-count`;
    const area = h('textarea', {
      id,
      class: `field field--area dossier__${kind}`,
      rows: 3,
      maxlength: MAX_INPUT_CHARS,
      'aria-describedby': `${hintId} ${countId}`,
      value: sec.d.inputs[key] ?? '',
    });
    const count = h('p', { id: countId, class: 'hint dossier__count' });
    const sync = (): void => {
      count.textContent = t('ui.jobs.dossiers.chars', { n: area.value.length, max: MAX_INPUT_CHARS });
    };
    area.addEventListener('input', () => {
      // maxlength does not stop a scripted or pasted value everywhere: capped here too.
      if (area.value.length > MAX_INPUT_CHARS) area.value = area.value.slice(0, MAX_INPUT_CHARS);
      sec.d.inputs[key] = area.value;
      sync();
    });
    sync();
    return h('div', { class: 'field-group' }, h('label', { for: id, class: 'label' }, t(`ui.jobs.dossiers.${kind}.label`)), area, count);
  }

  function costOrKey(sec: Sec): { line: HTMLElement; hasKey: boolean } {
    const hasKey = actions.hasKey();
    return { line: h('p', { id: `${sec.p}-cost`, class: 'hint dossier__cost' }, hasKey ? actions.cost(1) : t('ui.jobs.dossiers.needKey')), hasKey };
  }

  function prepareButton(sec: Sec, disabled: boolean, describedBy?: string): HTMLButtonElement {
    return h(
      'button',
      {
        type: 'button',
        class: 'btn btn--primary dossier__prepare',
        disabled,
        'aria-describedby': describedBy,
        onclick: () => {
          if (actions.hasKey()) actions.prepare(sec.id);
        },
      },
      t('ui.jobs.dossiers.prepare'),
    );
  }

  function partPanel(sec: Sec, part: DossierPart): HTMLElement[] {
    const { d, p } = sec;
    if (!hasPart(d, part)) return [h('p', { class: 'hint' }, t('ui.jobs.dossiers.notWritten'))];
    const words =
      part === 'letter' ? h('p', { id: `${p}-letter-words`, class: 'chip dossier__words', 'aria-live': 'polite' }) : null;
    const syncWords = (text: string): void => {
      if (!words) return;
      const n = letterWordCount(text);
      const label = t('ui.jobs.dossiers.words', { n, min: MIN_LETTER_WORDS, max: MAX_LETTER_WORDS });
      if (words.textContent !== label) words.textContent = label;
      words.classList.toggle('chip--warn', n < MIN_LETTER_WORDS || n > MAX_LETTER_WORDS);
    };
    const ed = markdownEditor({
      sourceId: `${p}-${part}-src`,
      countId: `${p}-${part}-todo`,
      previewId: `${p}-${part}-preview`,
      previewLabel: t(`ui.jobs.dossiers.${part}.preview`),
      text: (part === 'cv' ? d.cv : d.letter) ?? '',
      rows: 18,
      sourceClass: `dossier__src--${part}`,
      previewClass: `dossier__preview--${part}`,
      countClass: `dossier__todo--${part}`,
      changed: (v) => {
        if (part === 'cv') d.cv = v;
        else d.letter = v;
        syncWords(v);
      },
    });
    syncWords(ed.source.value);
    const srcId = ed.source.id;
    return [
      h('div', { class: 'chips dossier__counts' }, ed.count, words),
      h(
        'div',
        { class: 'editor' },
        h('div', { class: 'editor__source card' }, h('label', { for: srcId, class: 'label' }, t(`ui.jobs.dossiers.${part}.source`)), ed.source),
        h('div', { class: 'editor__preview' }, h('p', { class: 'label', 'aria-hidden': 'true' }, t(`ui.jobs.dossiers.${part}.preview`)), ed.preview),
      ),
      h(
        'div',
        { class: 'actions actions--end' },
        h(
          'button',
          { id: `${p}-${part}-pdf`, type: 'button', class: `btn btn--primary dossier__pdf--${part}`, onclick: () => actions.download(sec.id, part) },
          t(`ui.jobs.dossiers.${part}.download`),
        ),
      ),
    ];
  }

  function retryLabel(d: DossierState): string {
    const missing = PARTS.filter((part) => !hasPart(d, part));
    return t(missing.length === 1 ? `ui.jobs.dossiers.retry.${missing[0]}` : 'ui.jobs.dossiers.retry.both');
  }

  /** Heading, errors and the retry box (not while a retry runs: the status says what is being written). */
  function results(sec: Sec, pending: boolean): { nodes: HTMLElement[]; ready?: HTMLElement; firstError?: HTMLElement } {
    const { d, p } = sec;
    const nodes: HTMLElement[] = [];
    const any = PARTS.some((part) => hasPart(d, part));
    const ready = any ? h('h3', { id: `${p}-ready`, class: 'dossier__ready', tabindex: -1 }, t('ui.jobs.dossiers.ready')) : undefined;
    if (ready) nodes.push(ready);
    if (pending) return { nodes, ready };
    const errors = PARTS.flatMap((part) => {
      const kind = part === 'cv' ? d.cvError : d.letterError;
      if (!kind) return [];
      return [
        h(
          'p',
          { id: `${p}-${part}-error`, class: `form-error dossier__error dossier__error--${part}`, role: 'alert', tabindex: -1 },
          t(`ui.jobs.dossiers.error.${part}`, { error: t(`ui.key.error.${kind}`) }),
        ),
      ];
    });
    nodes.push(...errors);
    if (errors.length > 0) {
      const { line, hasKey } = costOrKey(sec);
      const noteId = `${p}-retry-note`;
      nodes.push(
        h(
          'div',
          { class: 'dossier__retry-box' },
          h('p', { id: noteId, class: 'hint dossier__retry-note' }, t('ui.jobs.dossiers.retryNote')),
          line,
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn--ghost dossier__retry',
              disabled: !hasKey,
              'aria-describedby': `${noteId} ${line.id}`,
              onclick: () => {
                if (actions.hasKey()) actions.prepare(sec.id);
              },
            },
            retryLabel(d),
          ),
        ),
      );
    }
    return { nodes, ready, firstError: errors[0] };
  }

  /**
   * The tabs and their editors, built once per section and kept in place: a part that arrives
   * later (retry) fills its own panel only, so an editor being used keeps its node, focus and caret.
   */
  function syncDocs(sec: Sec): void {
    const { d, p } = sec;
    if (!PARTS.some((part) => hasPart(d, part))) {
      if (sec.docs) sec.docsHost.replaceChildren();
      sec.docs = undefined;
      return;
    }
    if (!sec.docs) {
      const list = h('div', { class: 'tabs dossier__tabs', role: 'tablist', 'aria-label': t('ui.jobs.dossiers.tabs', { title: sec.title }) });
      const buttons = new Map<DossierPart, HTMLButtonElement>();
      const panels = new Map<DossierPart, { el: HTMLElement; present?: boolean }>();
      let current: DossierPart = 'cv';
      const select = (part: DossierPart, focus: boolean): void => {
        current = part;
        for (const x of PARTS) {
          const on = x === part;
          const b = buttons.get(x)!;
          b.setAttribute('aria-selected', String(on));
          b.tabIndex = on ? 0 : -1;
          panels.get(x)!.el.hidden = !on;
        }
        if (focus) buttons.get(part)!.focus();
      };
      for (const part of PARTS) {
        const tabId = `${p}-tab-${part}`;
        const panelId = `${p}-panel-${part}`;
        const b = h(
          'button',
          {
            id: tabId,
            type: 'button',
            role: 'tab',
            class: 'tab',
            'aria-controls': panelId,
            onclick: () => {
              d.tab = part;
              select(part, false);
            },
          },
          t(`ui.jobs.dossiers.tab.${part}`),
        );
        buttons.set(part, b);
        list.append(b);
        panels.set(part, { el: h('div', { id: panelId, class: 'dossier__panel', role: 'tabpanel', 'aria-labelledby': tabId }) });
      }
      list.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
        e.preventDefault();
        const i = PARTS.indexOf(current);
        const n = PARTS.length;
        const next = e.key === 'Home' ? PARTS[0]! : e.key === 'End' ? PARTS[n - 1]! : PARTS[(i + (e.key === 'ArrowRight' ? 1 : n - 1)) % n]!;
        d.tab = next;
        select(next, true);
      });
      sec.docs = { panels };
      sec.docsHost.replaceChildren(h('div', { class: 'dossier__docs' }, list, ...PARTS.map((part) => panels.get(part)!.el)));
      // The tab the user chose (kept across a language switch), else the first part that exists.
      select(d.tab && hasPart(d, d.tab) ? d.tab : PARTS.find((part) => hasPart(d, part))!, false);
    }
    for (const part of PARTS) {
      const panel = sec.docs.panels.get(part)!;
      const present = hasPart(d, part);
      if (panel.present === present) continue;
      panel.present = present;
      panel.el.replaceChildren(...partPanel(sec, part));
    }
  }

  function fill(sec: Sec): void {
    const { d, region, status, top } = sec;
    const active = document.activeElement as HTMLElement | null;
    const hadFocus = !!active && region.contains(active);
    const phase = actions.phase(sec.id);
    const pending = phase !== 'idle';
    if (pending) region.setAttribute('aria-busy', 'true');
    else region.removeAttribute('aria-busy');
    sec.inputs.hidden = dossierComplete(d);
    const any = PARTS.some((x) => hasPart(d, x));
    let statusText = '';
    let target: HTMLElement | undefined;
    if (pending && !any) {
      statusText = t(phase === 'queued' ? 'ui.jobs.dossiers.queued' : 'ui.jobs.dossiers.pending');
      top.replaceChildren(prepareButton(sec, true));
      target = status;
    } else if (pending || d.status === 'done' || d.status === 'error') {
      const r = results(sec, pending);
      if (pending) {
        // A retry: what is written stays visible and editable; the status names the missing part only.
        const missing = PARTS.find((x) => !hasPart(d, x))!;
        statusText = t(phase === 'queued' ? 'ui.jobs.dossiers.queued' : `ui.jobs.dossiers.retrying.${missing}`);
        target = status;
      } else {
        statusText = t(dossierComplete(d) ? 'ui.jobs.dossiers.readyStatus' : any ? 'ui.jobs.dossiers.partial' : 'ui.jobs.dossiers.failed');
        target = r.firstError ?? r.ready;
      }
      top.replaceChildren(...r.nodes);
    } else {
      const { line, hasKey } = costOrKey(sec);
      const btn = prepareButton(sec, !hasKey, line.id);
      top.replaceChildren(line, btn);
      target = btn;
    }
    syncDocs(sec);
    if (status.textContent !== statusText) status.textContent = statusText;
    // Focus follows the offer only when the focused control (Prepare, Retry) was replaced, or when it
    // sat on the status: an editor in use keeps the focus.
    if (hadFocus && (active === status || !active!.isConnected)) (target ?? region).focus();
  }

  const sectionEls = chosen.map(({ s, index, d }) => {
    const l = s.listing;
    const p = `dossier-${index}`;
    const titleId = `${p}-title`;
    const hintId = `${p}-inputs-hint`;
    const meta = [l.company, l.via ? t('ui.jobs.offers.via', { name: l.via }) : undefined, scoreText(s.rule.score)].filter((x): x is string => !!x);
    const status = h('p', { id: `${p}-status`, class: 'dossier__status', role: 'status', 'aria-live': 'polite', tabindex: -1 });
    const top = h('div', { class: 'dossier__top' });
    const docsHost = h('div', { class: 'dossier__docs-host' });
    const body = h('div', { class: 'dossier__body' }, top, docsHost);
    const region = h('div', { id: `${p}-region`, class: 'dossier__region', tabindex: -1 }, status, body);
    const partial = { d, p };
    const inputs = h(
      'div',
      { class: 'dossier__inputs' },
      h('p', { id: hintId, class: 'hint dossier__inputs-hint' }, t('ui.jobs.dossiers.inputsHint')),
      inputField(partial, 'why', hintId),
      inputField(partial, 'move', hintId),
    );
    const sec: Sec = { d, id: l.id, p, title: l.title, inputs, region, status, top, docsHost };
    secs.set(l.id, sec);
    const el = h(
      'section',
      { class: 'card dossier', 'aria-labelledby': titleId },
      h('h2', { id: titleId, class: 'dossier__title' }, l.title),
      h('p', { class: 'dossier__meta' }, meta.join(' · ')),
      inputs,
      region,
    );
    el.dataset.listingId = l.id;
    fill(sec);
    return el;
  });

  refreshTop();
  el.append(bar, h('div', { class: 'dossiers' }, ...sectionEls), nav);

  return {
    el,
    heading,
    refresh(id: string): void {
      const sec = secs.get(id);
      if (sec) fill(sec);
      refreshTop();
    },
  };
}
