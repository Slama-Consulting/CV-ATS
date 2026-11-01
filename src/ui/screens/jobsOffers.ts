// Screens 4 and 5 of "find missions", in ONE view: the scored offers (sort, filter by decision),
// a checkbox per row, the evaluation report of each row on demand, and the sticky action bar
// that prepares the dossiers of the ticked offers. Nothing here calls the model: the app does.
// Listing text (title, company, source, reasons, report) is untrusted: textContent only, the
// report goes through renderMarkdown, and an address becomes a link only when it is https.
// Row ids are never put in selectors: rows are found through Maps and dataset.
import { getLang, t } from '../../i18n';
import type { Decision, Listing, ScoredListing } from '../../search/types';
import type { AiErrorKind } from '../../types';
import { h } from '../dom';
import { renderMarkdown } from '../markdown';
import type { AppState, JobsState, OffersSort, ScreenView } from '../state';

const DECISIONS: readonly Decision[] = ['apply', 'consider', 'research', 'pass'];
const SORTS: readonly OffersSort[] = ['score', 'rate', 'date'];
/** Below this score a ticked offer gets the calm note (quality over quantity); it never blocks. */
export const LOW_SCORE = 4.0;
const SOURCE_ERROR_REASONS = ['blocked', 'changed', 'timeout', 'forbidden', 'parse_failed'];
const DAY_MS = 86_400_000;
/** Calendar day number in LOCAL time: a date-only string is that very day, not a UTC midnight. */
function localDay(value: string | number): number | undefined {
  if (typeof value === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS;
  }
  const ms = typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return undefined;
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
}

export interface JobsOffersActions {
  hasKey(): boolean;
  /** Display name of a source id (catalogue, engine or custom site); an unknown id as itself. */
  sourceName(sourceId: string): string;
  now(): number;
  /** The cost line of one report (only asked with a key). */
  reportCost(): string;
  /** The cost line of `n` dossiers (only asked with a key and n > 0). */
  dossierCost(n: number): string;
  isPending(id: string): boolean;
  reportError(id: string): AiErrorKind | undefined;
  /** The app calls the model, then `refreshReport(id)`. */
  generateReport(id: string): void;
  /** The only way to screen 6. */
  startDossiers(): void;
  backToCriteria(): void;
  newSearch(): void;
}

export interface JobsOffersView extends ScreenView {
  /** Redraws the report region of one row (pending, error, done); unknown or filtered ids are ignored. */
  refreshReport(id: string): void;
}

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function decisionOf(s: ScoredListing): Decision {
  return DECISIONS.includes(s.rule.decision) ? s.rule.decision : 'pass';
}

/** The top of the rate range, by kind: day rates, then yearly ones (never compared to a daily rate), then unknown. */
function rateKey(l: Listing): { group: number; value: number } {
  const v = [l.rate?.max, l.rate?.min].find(fin);
  if (v === undefined) return { group: 2, value: 0 };
  return { group: l.rate?.unit === 'year' ? 1 : 0, value: v };
}

function dateKey(l: Listing): number {
  const ms = l.postedAt ? Date.parse(l.postedAt) : Number.NaN;
  return Number.isFinite(ms) ? ms : Number.NEGATIVE_INFINITY;
}

/**
 * A new array: score descending, rate descending (top of the range) or most recent first; ties by
 * score, then title, then id, compared by code unit like the orchestrator (the same order everywhere).
 */
export function sortListings(list: readonly ScoredListing[], mode: OffersSort): ScoredListing[] {
  const cmpText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  const byScore = (a: ScoredListing, b: ScoredListing): number =>
    b.rule.score - a.rule.score || cmpText(a.listing.title, b.listing.title) || cmpText(a.listing.id, b.listing.id);
  const cmp = (a: ScoredListing, b: ScoredListing): number => {
    if (mode === 'rate') {
      const ka = rateKey(a.listing);
      const kb = rateKey(b.listing);
      return ka.group - kb.group || kb.value - ka.value || byScore(a, b);
    }
    if (mode === 'date') {
      const da = dateKey(a.listing);
      const db = dateKey(b.listing);
      // Not "db - da": -Infinity - -Infinity is NaN.
      return (da === db ? 0 : db > da ? 1 : -1) || byScore(a, b);
    }
    return byScore(a, b);
  };
  return [...list].sort(cmp);
}

function numberFormat(options: Intl.NumberFormatOptions): Intl.NumberFormat {
  return new Intl.NumberFormat(getLang() === 'fr' ? 'fr-FR' : 'en-GB', options);
}

function rateText(l: Listing): string {
  const r = l.rate;
  const lo = fin(r?.min) ? r.min : undefined;
  const hi = fin(r?.max) ? r.max : undefined;
  if (!r || (lo === undefined && hi === undefined)) return t('ui.jobs.offers.rate.none');
  const year = r.unit === 'year';
  // A yearly figure is in euros ("45000"), shown in thousands.
  const fmt = year
    ? (n: number) => numberFormat({ maximumFractionDigits: 1 }).format(n >= 1000 ? n / 1000 : n)
    : (n: number) => numberFormat({ maximumFractionDigits: 2, useGrouping: false }).format(n);
  const range = lo !== undefined && hi !== undefined && lo !== hi ? `${fmt(lo)}-${fmt(hi)}` : fmt((lo ?? hi) as number);
  const cur = r.currency === 'EUR' ? '€' : String(r.currency ?? '').slice(0, 8);
  return t(year ? 'ui.jobs.offers.rate.year' : 'ui.jobs.offers.rate.day', { range, cur });
}

function remoteText(l: Listing): string {
  switch (l.remote) {
    case 'full':
      return t('ui.jobs.offers.remote.full');
    case 'none':
      return t('ui.jobs.offers.remote.none');
    case 'partial':
      if (l.occasional) return t('ui.jobs.offers.remote.occasional');
      return fin(l.onSiteDaysPerWeek)
        ? t('ui.jobs.offers.remote.partialDays', { n: numberFormat({ maximumFractionDigits: 1 }).format(l.onSiteDaysPerWeek) })
        : t('ui.jobs.offers.remote.partial');
    default:
      return t('ui.jobs.offers.remote.unknown');
  }
}

/** Nothing for an unreadable or future date. */
function ageText(l: Listing, now: number): string | undefined {
  const posted = l.postedAt ? localDay(l.postedAt) : undefined;
  const today = localDay(now);
  if (posted === undefined || today === undefined) return undefined;
  const days = today - posted;
  if (days < 0) return undefined;
  if (days === 0) return t('ui.jobs.offers.age.today');
  if (days === 1) return t('ui.jobs.offers.age.yesterday');
  if (days < 7) return t('ui.jobs.offers.age.days', { n: days });
  if (days < 30) return t('ui.jobs.offers.age.weeks', { n: Math.floor(days / 7) });
  return t('ui.jobs.offers.age.months', { n: Math.floor(days / 30) });
}

function httpsUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}

export function renderJobsOffers(state: AppState, actions: JobsOffersActions): JobsOffersView {
  const j: JobsState = state.jobs!;
  const ui = j.offersUi;
  const listings = j.listings;
  const byId = new Map(listings.map((s) => [s.listing.id, s] as const));

  const heading = h('h1', { id: 'jobs-offers-heading', class: 'screen__title' }, t('ui.jobs.offers.heading'));
  const note = h('p', { id: 'jobs-offers-note', class: 'screen__lead' }, t('ui.jobs.offers.note'));
  const head = h('div', { class: 'screen__head' }, h('div', {}, heading, note));
  const nav = h(
    'div',
    { class: 'actions' },
    h('button', { id: 'jobs-offers-criteria', type: 'button', class: 'btn btn--ghost', onclick: () => actions.backToCriteria() }, t('ui.jobs.offers.criteria')),
    h('button', { id: 'jobs-offers-back', type: 'button', class: 'btn btn--ghost', onclick: () => actions.newSearch() }, t('ui.jobs.offers.back')),
  );
  const el = h('section', { class: 'screen screen--offers', 'aria-labelledby': 'jobs-offers-heading' }, head);

  // --- Nothing found at all ---
  if (listings.length === 0) {
    const reasons = j.searchResult?.sourceErrors ?? [];
    const skipped = j.searchResult?.pasteSkipped ?? [];
    const empty = h('div', { id: 'jobs-offers-empty', class: 'card' }, h('p', {}, t('ui.jobs.offers.empty')));
    if (reasons.length === 0 && skipped.length === 0) empty.append(h('p', { class: 'hint' }, t('ui.jobs.offers.emptyNoReason')));
    if (reasons.length > 0) {
      empty.append(
        h(
          'ul',
          { id: 'jobs-offers-empty-reasons', class: 'jobs-summary__errors' },
          ...reasons.map((e) =>
            h('li', {}, t(`ui.jobs.summary.error.${SOURCE_ERROR_REASONS.includes(e.reason) ? e.reason : 'unknown'}`, { source: actions.sourceName(e.sourceId) })),
          ),
        ),
      );
    }
    if (skipped.length > 0) {
      empty.append(h('p', { id: 'jobs-offers-empty-skipped', class: 'hint' }, t('ui.jobs.summary.skipped', { sources: skipped.map((id) => actions.sourceName(id)).join(', ') })));
    }
    el.append(empty, nav);
    return { el, heading, refreshReport: () => undefined };
  }

  // --- Summary, filter, sort ---
  const counts = DECISIONS.map((d) => listings.filter((s) => decisionOf(s) === d).length);
  const summary = h(
    'p',
    { id: 'jobs-offers-summary', class: 'offers-summary' },
    [t('ui.jobs.offers.count', { n: listings.length }), ...DECISIONS.map((d, i) => t('ui.jobs.offers.summaryItem', { label: t(`search.decision.${d}`), n: counts[i]! }))].join(' · '),
  );

  const filterBoxes = DECISIONS.map((d) => {
    const id = `jobs-offers-filter-${d}`;
    const input = h('input', {
      id,
      type: 'checkbox',
      checked: ui.decisions.includes(d),
      onchange: () => {
        ui.decisions = DECISIONS.filter((x) => (x === d ? input.checked : ui.decisions.includes(x)));
        renderList();
        refreshBar();
      },
    });
    return { d, input, row: h('div', { class: 'check' }, input, h('label', { for: id }, t(`search.decision.${d}`))) };
  });
  const filter = h(
    'fieldset',
    { id: 'jobs-offers-filter', class: 'offers-filter' },
    h('legend', { class: 'label' }, t('ui.jobs.offers.filter.legend')),
    ...filterBoxes.map((f) => f.row),
  );

  const sort = h(
    'select',
    {
      id: 'jobs-offers-sort',
      class: 'field field--select',
      onchange: () => {
        ui.sort = SORTS.includes(sort.value as OffersSort) ? (sort.value as OffersSort) : 'score';
        renderList();
      },
    },
    ...SORTS.map((s) => h('option', { value: s }, t(`ui.jobs.offers.sort.${s}`))),
  );
  sort.value = ui.sort;
  const sortField = h('div', { class: 'field-group offers-sort' }, h('label', { for: 'jobs-offers-sort', class: 'label' }, t('ui.jobs.offers.sort.label')), sort);

  const shown = h('p', { id: 'jobs-offers-shown', class: 'hint' });
  const filteredSlot = h('div', {});
  const list = h('ul', { id: 'jobs-offers-list', class: 'offers' });

  // --- Rows ---
  interface Row {
    li: HTMLLIElement;
    toggle: HTMLButtonElement;
    region: HTMLElement;
    costId: string;
    index: number;
  }
  let rows = new Map<string, Row>();

  function fillRegion(id: string): void {
    const row = rows.get(id);
    const s = byId.get(id);
    if (!row || !s) return;
    const { region } = row;
    // The focused button (Generate) is replaced below: focus must not fall back to the page.
    const hadFocus = region.contains(document.activeElement);
    const open = ui.expanded.includes(id);
    const pending = actions.isPending(id);
    if (pending) region.setAttribute('aria-busy', 'true');
    else region.removeAttribute('aria-busy');
    // Built only when open: a long report is not rendered for a collapsed row.
    if (!open) {
      region.replaceChildren();
      return;
    }
    if (s.report) {
      region.replaceChildren(renderMarkdown(s.report));
      if (hadFocus) region.focus();
      return;
    }
    if (!actions.hasKey()) {
      region.replaceChildren(h('p', { class: 'hint' }, t('ui.jobs.offers.report.needKey')));
      if (hadFocus) region.focus();
      return;
    }
    const error = actions.reportError(id);
    const cost = h('p', { id: row.costId, class: 'hint offer__report-cost' }, actions.reportCost());
    const generate = h(
      'button',
      {
        type: 'button',
        class: 'btn btn--ghost offer__generate',
        disabled: pending,
        'aria-describedby': pending ? undefined : row.costId,
        onclick: () => actions.generateReport(id),
      },
      t('ui.jobs.offers.report.generate'),
    );
    region.replaceChildren(generate, pending ? h('p', { class: 'hint', role: 'status' }, t('ui.jobs.offers.report.pending')) : cost);
    if (error) region.append(h('p', { class: 'form-error offer__report-error', role: 'alert' }, t(`ui.key.error.${error}`)));
    // Pending: the button is disabled, so the region keeps the focus; after an error the new button gets it back.
    if (hadFocus) (pending ? region : generate).focus();
  }

  function renderRow(s: ScoredListing): HTMLLIElement {
    const l = s.listing;
    const index = listings.indexOf(s);
    const pick = `jobs-offer-${index}-pick`;
    const regionId = `jobs-offer-${index}-report`;
    const decision = decisionOf(s);
    const box = h('input', {
      id: pick,
      type: 'checkbox',
      checked: j.selected.includes(l.id),
      onchange: () => {
        j.selected = j.selected.filter((x) => x !== l.id);
        if (box.checked) j.selected.push(l.id);
        refreshBar();
      },
    });
    // An "unknown" fact already said by a rule reason is shown once (in the reasons).
    const rateKnown = s.rule.reasons.includes('search.reason.rateUnknown') ? undefined : rateText(l);
    const remoteKnown = s.rule.reasons.includes('search.reason.remoteUnknown') ? undefined : remoteText(l);
    const meta = [l.company, l.via ? t('ui.jobs.offers.via', { name: l.via }) : undefined, actions.sourceName(l.sourceId), rateKnown, remoteKnown, ageText(l, actions.now())].filter(
      (x): x is string => !!x,
    );
    const link = httpsUrl(l.url);
    const toggle = h('button', { type: 'button', class: 'btn btn--link offer__toggle', 'aria-controls': regionId, 'aria-expanded': 'false' });
    const region = h('div', { id: regionId, class: 'offer__report', tabindex: -1, hidden: true });
    const syncToggle = (): void => {
      const open = ui.expanded.includes(l.id);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.textContent = t(open ? 'ui.jobs.offers.report.hide' : 'ui.jobs.offers.report.show');
      region.hidden = !open;
    };
    toggle.addEventListener('click', () => {
      ui.expanded = ui.expanded.includes(l.id) ? ui.expanded.filter((x) => x !== l.id) : [...ui.expanded, l.id];
      syncToggle();
      fillRegion(l.id);
    });
    const li = h(
      'li',
      { class: 'offer' },
      h('div', { class: 'offer__top check' }, box, h('label', { for: pick, class: 'offer__title' }, l.title)),
      h(
        'p',
        { class: 'offer__line' },
        h('span', { class: `pill offer__pill pill--${decision}` }, t(`search.decision.${decision}`)),
        ' ',
        h('span', { class: 'offer__score' }, t('ui.jobs.offers.score', { score: numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(s.rule.score) })),
      ),
      h('p', { class: 'offer__meta' }, meta.join(' · ')),
      s.rule.reasons.length > 0 ? h('ul', { class: 'offer__reasons' }, ...s.rule.reasons.map((r) => h('li', {}, t(r)))) : null,
      link
        ? h('p', { class: 'offer__open' }, h('a', { class: 'offer__link', href: link, target: '_blank', rel: 'noopener noreferrer', 'aria-label': t('ui.jobs.offers.openListingNamed', { title: l.title }) }, t('ui.jobs.offers.openListing')))
        : null,
      h('div', { class: 'offer__actions' }, toggle),
      region,
    );
    li.dataset.listingId = l.id;
    rows.set(l.id, { li, toggle, region, costId: `jobs-offer-${index}-cost`, index });
    syncToggle();
    fillRegion(l.id);
    return li;
  }

  function renderList(): void {
    const visible = sortListings(
      listings.filter((s) => ui.decisions.includes(decisionOf(s))),
      ui.sort,
    );
    rows = new Map();
    list.replaceChildren(...visible.map(renderRow));
    list.hidden = visible.length === 0;
    shown.textContent = t('ui.jobs.offers.shown', { n: visible.length, total: listings.length });
    filteredSlot.replaceChildren(
      ...(visible.length === 0
        ? [
            h(
              'div',
              { id: 'jobs-offers-filtered', class: 'note' },
              h('p', {}, t('ui.jobs.offers.filtered')),
              h(
                'button',
                {
                  id: 'jobs-offers-filter-reset',
                  type: 'button',
                  class: 'btn btn--ghost',
                  onclick: () => {
                    ui.decisions = [...DECISIONS];
                    for (const f of filterBoxes) f.input.checked = true;
                    renderList();
                    refreshBar();
                  },
                },
                t('ui.jobs.offers.filterReset'),
              ),
            ),
          ]
        : []),
    );
  }

  // --- Action bar ---
  const live = h('p', { id: 'jobs-offers-selected', class: 'offers-bar__count', role: 'status', 'aria-live': 'polite' });
  const notes = h('div', { class: 'offers-bar__notes' });
  const hint = h('p', { id: 'jobs-offers-hint', class: 'hint offers-bar__hint' });
  const prepare = h('button', { id: 'jobs-offers-prepare', type: 'button', class: 'btn btn--primary', 'aria-describedby': 'jobs-offers-hint', onclick: () => {
    // Defense in depth: the button is disabled in these cases, a forced click does nothing either.
    if (actions.hasKey() && j.selected.some((id) => byId.has(id))) actions.startDossiers();
  } });
  const bar = h('div', { id: 'jobs-offers-bar', class: 'offers-bar' }, live, notes, hint, prepare);

  function refreshBar(): void {
    const ids = j.selected.filter((id) => byId.has(id));
    const n = ids.length;
    const hasKey = actions.hasKey();
    live.textContent = t('ui.jobs.offers.selected', { n });
    const hidden = ids.filter((id) => !ui.decisions.includes(decisionOf(byId.get(id)!))).length;
    const low = ids.some((id) => byId.get(id)!.rule.score < LOW_SCORE);
    notes.replaceChildren(
      ...[
        hidden > 0 ? h('p', { id: 'jobs-offers-hidden', class: 'hint' }, t('ui.jobs.offers.hiddenSelected', { n: hidden })) : null,
        low ? h('p', { id: 'jobs-offers-lowscore', class: 'hint' }, t('ui.jobs.offers.lowScore')) : null,
      ].filter((x): x is HTMLParagraphElement => x !== null),
    );
    hint.textContent = !hasKey ? t('ui.jobs.offers.needKeyDossiers') : n === 0 ? t('ui.jobs.offers.pickHint') : actions.dossierCost(n);
    prepare.textContent = t('ui.jobs.offers.prepare', { n });
    prepare.disabled = n === 0 || !hasKey;
  }

  renderList();
  refreshBar();
  el.append(h('div', { class: 'card' }, summary, h('div', { class: 'offers-controls' }, filter, sortField), shown, filteredSlot, list), nav, bar);

  return {
    el,
    heading,
    refreshReport(id: string): void {
      fillRegion(id);
    },
  };
}
