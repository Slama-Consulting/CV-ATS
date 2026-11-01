// TEMPORARY placeholder of screen 4 ("offres notées"), Task 12b: it only shows the count and
// the titles sorted by score so the journey can be followed end to end. The next dispatch
// (Task 12c) replaces this file with the real list (checkboxes, sort, filter, reports).
// Listing titles are untrusted: textContent only.
import { getLang, t } from '../../i18n';
import type { ScoredListing } from '../../search/types';
import { h } from '../dom';
import type { ScreenView } from '../state';

export function renderJobsOffers(listings: ScoredListing[], actions: { back(): void }): ScreenView {
  const heading = h('h1', { id: 'jobs-offers-heading', class: 'screen__title' }, t('ui.jobs.offers.heading'));
  const fmt = new Intl.NumberFormat(getLang() === 'fr' ? 'fr-FR' : 'en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const sorted = [...listings].sort((a, b) => b.rule.score - a.rule.score);
  const list = h(
    'ol',
    { id: 'jobs-offers-list', class: 'jobs-offers' },
    ...sorted.map((s) => h('li', {}, `${t('ui.jobs.offers.score', { score: fmt.format(s.rule.score) })} · ${s.listing.title}`)),
  );
  const el = h(
    'section',
    { class: 'screen screen--offers', 'aria-labelledby': 'jobs-offers-heading' },
    h('div', { class: 'screen__head' }, h('div', {}, heading, h('p', { class: 'screen__lead' }, t('ui.jobs.offers.count', { n: sorted.length })))),
    h('div', { class: 'card' }, list),
    h('div', { class: 'actions' }, h('button', { id: 'jobs-offers-back', type: 'button', class: 'btn btn--ghost', onclick: () => actions.back() }, t('ui.jobs.offers.back'))),
  );
  return { el, heading };
}
