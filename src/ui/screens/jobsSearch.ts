// Screen 3 of "find missions": the search floor (scene), a Cancel button for the whole
// run, the paste panel of each link source, and the summary when the search ends.
// Source labels of custom sites, pasted text and error details are untrusted: textContent only.
// Links open in a new tab with rel="noopener noreferrer"; only https addresses become links.
import { getLang, t } from '../../i18n';
import { MAX_PASTE_CHARS } from '../../search/parsePaste';
import { buildSearchUrl, type LinkSource } from '../../search/sources';
import { h } from '../dom';
import type { ScreenView } from '../state';

export interface SummaryError {
  label: string;
  reason: string;
  /** The search address of the source (blocked or changed), to try by hand. */
  href?: string;
}

export interface SearchSummary {
  count: number;
  errors: SummaryError[];
  skipped: string[];
  reportErrors: number;
  /** Skipped link sites that can still be pasted now, after the results. */
  late?: { id: string; label: string }[];
}

/** How the paste panel of a running search lets the run go on without the user. */
export interface PasteOptions {
  /** "Skip all the remaining sites" was clicked, or the countdown ran out. */
  skipAll(): void;
  /** Seconds before the remaining sites are skipped by themselves; absent = no countdown. */
  autoSkipSeconds?: number;
  /** The user touched the panel: the countdown is over for this search. */
  interacted(): void;
}

export interface JobsSearchView extends ScreenView {
  sceneRoot: HTMLElement;
  /** Where the extension block (open all / read the tabs) is mounted; empty without it. */
  extRoot: HTMLElement;
  /** Shows the paste panel of one source; null = skipped, or the run was cancelled. */
  askPaste(source: LinkSource | undefined, sourceId: string, titles: string[], signal: AbortSignal, opts?: PasteOptions): Promise<string | null>;
  /** The same panel under the summary, for a site added after the results; null = closed. */
  askLatePaste(source: LinkSource | undefined, sourceId: string, titles: string[], signal: AbortSignal): Promise<string | null>;
  /** Settles a pending paste with null and removes its panel. */
  closePaste(): void;
  /** Stops the countdown of the open paste panel, if any (the user is busy elsewhere on the screen). */
  stopAutoSkip(): void;
  /** The line "time left" under the title; an empty text hides it. */
  setEta(text: () => string): void;
  /** A status line under the summary (a late paste being read, or its outcome). */
  setLateStatus(text: (() => string) | undefined): void;
  showSummary(s: SearchSummary, actions: { offers?: () => void; restart: () => void; addLate?: (id: string) => void }): void;
  showFailed(restart: () => void): void;
  relabel(): void;
}

const HTTPS = /^https:\/\//i;
/** Error reasons with a wording of their own; any other gets the generic one. */
const REASONS = ['blocked', 'changed', 'timeout', 'forbidden', 'parse_failed'];

/** The address to open for a source: its search page, else its home page; https only. */
export function sourceHref(source: LinkSource | undefined, titles: string[]): { href: string; home: boolean } | undefined {
  if (!source) return undefined;
  const search = buildSearchUrl(source, titles);
  if (search && HTTPS.test(search)) return { href: search, home: false };
  if (source.homeUrl && HTTPS.test(source.homeUrl)) return { href: source.homeUrl, home: true };
  return undefined;
}

function externalLink(id: string | undefined, href: string): HTMLAnchorElement {
  return h('a', { id, href, target: '_blank', rel: 'noopener noreferrer', class: 'btn btn--ghost' });
}

function fmt(n: number): string {
  return new Intl.NumberFormat(getLang() === 'fr' ? 'fr-FR' : 'en-GB').format(n);
}

/** `hasKey`: with a key a pasted results page is read by the model; without, one listing per paste. */
export function renderJobsSearch(onCancel: () => void, hasKey: boolean): JobsSearchView {
  const heading = h('h1', { id: 'jobs-search-heading', class: 'screen__title' });
  const intro = h('p', { class: 'screen__lead' });
  const sceneRoot = h('div', { class: 'scene-host' });
  const extRoot = h('div', { class: 'ext-host' });
  const panel = h('div', { class: 'run-panel' });
  const lateHost = h('div', { class: 'run-panel' });
  const lateStatus = h('p', { id: 'jobs-late-status', class: 'hint', role: 'status', hidden: true });
  const eta = h('p', { id: 'jobs-eta', class: 'jobs-eta', hidden: true });
  const cancel = h('button', { id: 'jobs-cancel', type: 'button', class: 'btn btn--ghost run-cancel', onclick: () => onCancel() });
  const el = h(
    'section',
    { class: 'screen screen--running screen--search', 'aria-labelledby': 'jobs-search-heading' },
    h('div', { class: 'screen__head run-head' }, h('div', {}, heading, intro, eta), cancel),
    sceneRoot,
    extRoot,
    panel,
    lateStatus,
    lateHost,
  );

  const labels: Array<() => void> = [];
  const label = (node: HTMLElement, text: () => string) => {
    const apply = () => {
      node.textContent = text();
    };
    apply();
    labels.push(apply);
  };
  /** Labels of the current paste panel only: reset with each panel, so closed panels are not kept. */
  let panelLabels: Array<() => void> = [];
  const plabel = (node: HTMLElement, text: () => string) => {
    const apply = () => {
      node.textContent = text();
    };
    apply();
    panelLabels.push(apply);
  };
  label(heading, () => t('ui.jobs.search.heading'));
  label(intro, () => t('ui.jobs.search.lead'));
  label(cancel, () => t('ui.jobs.search.cancel'));

  let etaText: () => string = () => '';
  const applyEta = (): void => {
    const text = etaText();
    eta.textContent = text;
    eta.hidden = text === '';
  };
  labels.push(applyEta);
  function setEta(text: () => string): void {
    etaText = text;
    applyEta();
  }

  let lateText: (() => string) | undefined;
  const applyLate = (): void => {
    lateStatus.textContent = lateText ? lateText() : '';
    lateStatus.hidden = !lateText;
  };
  labels.push(applyLate);
  function setLateStatus(text: (() => string) | undefined): void {
    lateText = text;
    applyLate();
  }

  let pending: (() => void) | undefined;
  let stopCountdown: (() => void) | undefined;

  function closePaste(): void {
    pending?.();
  }

  function stopAutoSkip(): void {
    stopCountdown?.();
  }

  function askPaste(source: LinkSource | undefined, sourceId: string, titles: string[], signal: AbortSignal, opts?: PasteOptions): Promise<string | null> {
    return openPaste(panel, source, sourceId, titles, signal, opts);
  }

  function askLatePaste(source: LinkSource | undefined, sourceId: string, titles: string[], signal: AbortSignal): Promise<string | null> {
    return openPaste(lateHost, source, sourceId, titles, signal, undefined);
  }

  function openPaste(
    host: HTMLElement,
    source: LinkSource | undefined,
    sourceId: string,
    titles: string[],
    signal: AbortSignal,
    opts: PasteOptions | undefined,
  ): Promise<string | null> {
    closePaste(); // one panel at a time
    if (signal.aborted) return Promise.resolve(null);
    const name = source?.label ?? sourceId;
    panelLabels = [];
    // Without a key each paste is read locally as ONE listing (parseSingleOffer): the texts say so.
    const homeHint = hasKey ? 'ui.jobs.paste.homeHint' : 'ui.jobs.paste.homeHintNoKey';
    const searchHint = hasKey ? 'ui.jobs.paste.hint' : 'ui.jobs.paste.hintNoKey';
    return new Promise((resolve) => {
      const title = h('h2', { id: 'paste-title', class: 'card__title' });
      plabel(title, () => t('ui.jobs.paste.title', { source: name }));
      const target = sourceHref(source, titles);
      const link = target ? externalLink('paste-link', target.href) : null;
      if (link) plabel(link, () => t(target!.home ? 'ui.jobs.paste.openHome' : 'ui.jobs.paste.open', { source: name }));
      const hint = h('p', { id: 'paste-hint', class: 'hint' });
      plabel(hint, () => t(target?.home || !target ? homeHint : searchHint));
      const text = h('textarea', {
        id: 'paste-text',
        class: 'field field--area',
        rows: 8,
        maxlength: MAX_PASTE_CHARS,
        'aria-describedby': 'paste-hint paste-count',
      });
      const count = h('p', { id: 'paste-count', class: 'hint' });
      plabel(count, () => t('ui.jobs.paste.count', { n: fmt(text.value.length), max: fmt(MAX_PASTE_CHARS) }));
      const msg = h('p', { id: 'paste-msg', class: 'form-error', 'aria-live': 'assertive' });
      let msgKey = '';
      plabel(msg, () => (msgKey ? t(msgKey) : ''));
      const analyze = h('button', { id: 'paste-analyze', type: 'button', class: 'btn btn--primary' });
      const skip = h('button', { id: 'paste-skip', type: 'button', class: 'btn btn--ghost' });
      plabel(analyze, () => t('ui.jobs.paste.analyze'));
      plabel(skip, () => t(opts ? 'ui.jobs.paste.skip' : 'ui.jobs.paste.close'));
      // A running search only: one click, or no action at all, lets it go on without the other sites.
      const skipAll = opts ? h('button', { id: 'paste-skip-all', type: 'button', class: 'btn btn--ghost' }) : null;
      if (skipAll) plabel(skipAll, () => t('ui.jobs.paste.skipAll'));
      const auto = opts?.autoSkipSeconds ? h('p', { id: 'paste-auto', class: 'note note--warn', role: 'status' }) : null;
      let secondsLeft = opts?.autoSkipSeconds ?? 0;
      if (auto) plabel(auto, () => (secondsLeft > 0 ? t('ui.jobs.paste.auto', { n: secondsLeft }) : ''));
      const textLabel = h('label', { for: 'paste-text', class: 'label' });
      plabel(textLabel, () => t(hasKey ? 'ui.jobs.paste.label' : 'ui.jobs.paste.labelNoKey'));

      const box = h(
        'section',
        { id: 'paste-panel', class: 'card paste-panel', 'aria-labelledby': 'paste-title' },
        title,
        link ? h('p', { class: 'paste-panel__link' }, link) : null,
        auto,
        hint,
        h('div', { class: 'field-group' }, textLabel, text, count),
        msg,
        h('div', { class: 'actions' }, analyze, skip, skipAll),
      );

      let settled = false;
      const settle = (v: string | null): void => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        if (pending === settleNull) pending = undefined;
        endCountdown();
        box.remove();
        resolve(v);
      };
      let timer: ReturnType<typeof setInterval> | undefined;
      const endCountdown = (): void => {
        if (timer !== undefined) clearInterval(timer);
        timer = undefined;
        if (stopCountdown === endCountdown) stopCountdown = undefined;
        secondsLeft = 0;
        if (auto) auto.hidden = true;
      };
      /** The user is doing something with this panel: no countdown any more, for the whole search. */
      const touched = (): void => {
        if (timer === undefined) return;
        endCountdown();
        opts?.interacted();
      };
      if (auto && opts) {
        stopCountdown = endCountdown;
        timer = setInterval(() => {
          secondsLeft--;
          if (secondsLeft > 0) {
            auto.textContent = t('ui.jobs.paste.auto', { n: secondsLeft });
            return;
          }
          endCountdown();
          opts.skipAll();
          settle(null);
        }, 1000);
      }
      link?.addEventListener('click', touched);
      text.addEventListener('focus', touched);
      text.addEventListener('paste', touched);
      const settleNull = () => settle(null);
      const onAbort = (): void => settle(null);
      signal.addEventListener('abort', onAbort, { once: true });
      pending = settleNull;

      text.addEventListener('input', () => {
        touched();
        count.textContent = t('ui.jobs.paste.count', { n: fmt(text.value.length), max: fmt(MAX_PASTE_CHARS) });
        if (msgKey) {
          msgKey = '';
          msg.textContent = '';
        }
      });
      analyze.addEventListener('click', () => {
        const v = text.value.slice(0, MAX_PASTE_CHARS);
        if (!v.trim()) {
          msgKey = 'ui.jobs.paste.empty';
          msg.textContent = t(msgKey);
          text.focus();
          return;
        }
        settle(v);
      });
      skip.addEventListener('click', () => settle(null));
      skipAll?.addEventListener('click', () => {
        opts?.skipAll();
        settle(null);
      });

      host.replaceChildren(box);
      title.setAttribute('tabindex', '-1');
      title.focus({ preventScroll: true });
      const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      box.scrollIntoView?.({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    });
  }

  function showSummary(s: SearchSummary, actions: { offers?: () => void; restart: () => void; addLate?: (id: string) => void }): void {
    closePaste();
    extRoot.replaceChildren();
    cancel.hidden = true;
    setEta(() => '');
    const msg = h('p', { id: 'jobs-summary-msg', class: 'run-done__msg' });
    label(msg, () => (s.count > 0 ? t('ui.jobs.summary.done', { n: s.count }) : t('ui.jobs.summary.none')));
    const box = h('div', { id: 'jobs-summary', class: 'card run-done jobs-summary', role: 'status' }, msg);

    if (s.errors.length > 0) {
      const errTitle = h('h2', { class: 'card__title' });
      label(errTitle, () => t('ui.jobs.summary.errorsTitle'));
      const list = h('ul', { class: 'jobs-summary__errors' });
      for (const e of s.errors) {
        const line = h('span', {});
        const key = `ui.jobs.summary.error.${REASONS.includes(e.reason) ? e.reason : 'unknown'}`;
        label(line, () => t(key, { source: e.label }));
        const offerLink = (e.reason === 'blocked' || e.reason === 'changed') && e.href ? externalLink(undefined, e.href) : null;
        if (offerLink) label(offerLink, () => t('ui.jobs.summary.openSearch', { source: e.label }));
        list.appendChild(h('li', {}, line, offerLink ? ' ' : null, offerLink));
      }
      box.append(errTitle, list);
    }
    if (s.skipped.length > 0) {
      const skipped = h('p', { id: 'jobs-skipped', class: 'hint' });
      label(skipped, () => t('ui.jobs.summary.skipped', { sources: s.skipped.join(', ') }));
      box.appendChild(skipped);
    }
    if (s.reportErrors > 0) {
      const rep = h('p', { class: 'hint' });
      label(rep, () => t('ui.jobs.summary.reportErrors', { n: s.reportErrors }));
      box.appendChild(rep);
    }
    if (actions.addLate && s.late && s.late.length > 0) {
      const lateTitle = h('h2', { class: 'card__title' });
      label(lateTitle, () => t('ui.jobs.late.title'));
      const lateHint = h('p', { class: 'hint' });
      label(lateHint, () => t('ui.jobs.late.hint'));
      const list = h('div', { id: 'jobs-late', class: 'actions' });
      for (const site of s.late) {
        const add = h('button', { type: 'button', class: 'btn btn--ghost jobs-late__add', 'data-source': site.id, onclick: () => actions.addLate!(site.id) });
        label(add, () => t('ui.jobs.late.add', { source: site.label }));
        list.appendChild(add);
      }
      box.append(lateTitle, lateHint, list);
    }
    const buttons = h('div', { class: 'actions' });
    let first: HTMLButtonElement | undefined;
    if (actions.offers) {
      const see = h('button', { id: 'jobs-see-offers', type: 'button', class: 'btn btn--primary', onclick: actions.offers });
      label(see, () => t('ui.jobs.summary.seeOffers'));
      buttons.appendChild(see);
      first = see;
    }
    const restart = h('button', { id: 'jobs-restart', type: 'button', class: 'btn btn--ghost', onclick: actions.restart });
    label(restart, () => t('ui.jobs.summary.restart'));
    buttons.appendChild(restart);
    box.appendChild(buttons);
    panel.replaceChildren(box);
    (first ?? restart).focus();
  }

  function showFailed(restart: () => void): void {
    closePaste();
    extRoot.replaceChildren();
    cancel.hidden = true;
    setEta(() => '');
    const msg = h('p', { id: 'jobs-failed', class: 'form-error' });
    const btn = h('button', { id: 'jobs-restart', type: 'button', class: 'btn btn--ghost', onclick: restart });
    label(msg, () => t('ui.jobs.failed'));
    label(btn, () => t('ui.jobs.summary.restart'));
    panel.replaceChildren(h('div', { class: 'card run-done', role: 'alert' }, msg, btn));
    btn.focus();
  }

  return {
    el,
    heading,
    sceneRoot,
    extRoot,
    askPaste,
    askLatePaste,
    closePaste,
    stopAutoSkip,
    setEta,
    setLateStatus,
    showSummary,
    showFailed,
    relabel() {
      for (const apply of labels) apply();
      for (const apply of panelLabels) apply();
    },
  };
}
