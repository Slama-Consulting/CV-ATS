// History screen: past runs stored in this browser only. Offer labels, findings and
// CV text came from the user, the offer or a model: textContent only.
import { getLang, t } from '../../i18n';
import { h } from '../dom';
import type { HistoryEntry } from '../history';
import type { ScreenView } from '../state';

export interface HistoryActions {
  open(id: string): void;
  remove(id: string): void;
  clearAll(): void;
  setEnabled(on: boolean): void;
  back(): void;
}

function pct(total: number): number {
  return Number.isFinite(total) ? Math.max(0, Math.min(100, Math.round(total))) : 0;
}

function when(at: number): string {
  try {
    return new Intl.DateTimeFormat(getLang(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at));
  } catch {
    return new Date(at).toISOString().slice(0, 16).replace('T', ' ');
  }
}

/** `searchData`: search settings are stored, so "Clear all" has something to erase even without entries. */
export function renderHistory(entries: HistoryEntry[], enabled: boolean, searchData: boolean, actions: HistoryActions): ScreenView {
  const heading = h('h1', { id: 'history-heading', class: 'screen__title' }, t('ui.history.title'));

  const toggle = h('input', { id: 'history-on', type: 'checkbox', onchange: (e: Event) => actions.setEnabled((e.target as HTMLInputElement).checked) });
  toggle.checked = enabled;
  const settings = h(
    'div',
    { class: 'card' },
    h('p', { class: 'hint' }, t('ui.history.privacy')),
    h('div', { class: 'check' }, toggle, h('label', { for: 'history-on' }, t('ui.history.enable'))),
  );

  const list = h('ol', { id: 'history-list', class: 'history' });
  for (const e of entries) {
    const hasCv = e.cv.trim() !== '';
    const tag = (s: HistoryEntry['before']) => t(s.kind === 'partial' ? 'ui.results.partialTag' : 'ui.results.fullTag');
    const scores = hasCv
      ? t('ui.history.scores', { before: pct(e.before.total), after: pct(e.score.total), tag: tag(e.score) })
      : t('ui.history.scoreOnly', { score: pct(e.before.total), tag: tag(e.before) });
    list.append(
      h(
        'li',
        { class: 'card history__item', 'data-id': e.id },
        h('p', { class: 'history__date' }, when(e.at)),
        h('p', { class: 'history__offer' }, e.offer || t('ui.history.noOffer')),
        h('p', { class: 'history__scores' }, scores),
        e.findings.length > 0
          ? h('ul', { class: 'history__findings' }, ...e.findings.slice(0, 3).map((f) => h('li', {}, f.problem)))
          : null,
        h(
          'div',
          { class: 'actions' },
          h('button', { type: 'button', class: 'btn btn--primary history__open', onclick: () => actions.open(e.id) }, t('ui.history.open')),
          h('button', { type: 'button', class: 'btn btn--ghost history__remove', onclick: () => actions.remove(e.id) }, t('ui.history.remove')),
        ),
      ),
    );
  }

  const clear = h(
    'button',
    { id: 'history-clear', type: 'button', class: 'btn btn--ghost', onclick: () => actions.clearAll() },
    t('ui.history.clear'),
  );
  const back = h('button', { id: 'history-back', type: 'button', class: 'btn btn--ghost', onclick: () => actions.back() }, t('ui.history.back'));

  const el = h(
    'section',
    { class: 'screen screen--history', 'aria-labelledby': 'history-heading' },
    h('div', { class: 'screen__head' }, heading),
    settings,
    entries.length === 0 ? h('p', { id: 'history-empty', class: 'hint' }, t(enabled ? 'ui.history.empty' : 'ui.history.emptyOff')) : list,
    h('div', { class: 'actions actions--end' }, entries.length > 0 || searchData ? clear : null, back),
  );
  return { el, heading };
}
