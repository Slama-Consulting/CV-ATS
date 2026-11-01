// TEMPORARY placeholder of screen 6 ("dossiers"), Task 12c: it only proves the journey reaches
// the screen (heading, the chosen offers, a way back). Task 12d replaces this file with the real
// screen (optional fields, tailored CV and letter in the editor, PDF export).
// Listing titles are untrusted: textContent only.
import { t } from '../../i18n';
import { h } from '../dom';
import type { ScreenView } from '../state';

export function renderJobsDossiers(chosen: { id: string; title: string; status: string }[], actions: { back(): void }): ScreenView {
  const heading = h('h1', { id: 'jobs-dossiers-heading', class: 'screen__title' }, t('ui.jobs.dossiers.heading'));
  const items = chosen.map((c) => {
    const li = h('li', {}, c.title);
    li.dataset.listingId = c.id;
    li.dataset.status = c.status;
    return li;
  });
  const el = h(
    'section',
    { class: 'screen screen--dossiers', 'aria-labelledby': 'jobs-dossiers-heading' },
    h('div', { class: 'screen__head' }, h('div', {}, heading, h('p', { class: 'screen__lead' }, t('ui.jobs.dossiers.soon')))),
    h('div', { class: 'card' }, h('p', {}, t('ui.jobs.dossiers.lead')), h('ul', { id: 'jobs-dossiers-list' }, ...items)),
    h('div', { class: 'actions' }, h('button', { id: 'jobs-dossiers-back', type: 'button', class: 'btn btn--ghost', onclick: () => actions.back() }, t('ui.jobs.dossiers.back'))),
  );
  return { el, heading };
}
