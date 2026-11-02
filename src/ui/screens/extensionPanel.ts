// The extension's block on the search screen: "open all searches", "read the open tabs",
// a cancel that is always visible, and one status line per tab.
// Source labels are untrusted (custom sites): textContent only, through h().
import { getLang, t } from '../../i18n';
import type { SessionSnapshot, TabSnapshot } from '../../search/extensionSession';
import { h } from '../dom';

export interface ExtensionPanelActions {
  open(): void;
  read(): void;
  stop(): void;
}

export interface ExtensionPanel {
  update(s: SessionSnapshot): void;
  relabel(): void;
  destroy(): void;
}

const OTHER_STATES = new Set(['empty', 'login_wall', 'loading', 'closed', 'no_permission', 'navigated_away', 'failed', 'not_tracked']);

function fmt(n: number): string {
  return new Intl.NumberFormat(getLang() === 'fr' ? 'fr-FR' : 'en-GB').format(n);
}

/** Shown when no extension answers: the panel works as before, this only says how to add it. */
export function mountExtensionHint(host: HTMLElement): ExtensionPanel {
  const title = h('h2', { id: 'ext-missing-title', class: 'card__title' });
  const lead = h('p', { class: 'hint' });
  const steps = [1, 2, 3, 4].map(() => h('li', {}));
  const box = h('section', { id: 'ext-missing', class: 'card ext-panel', 'aria-labelledby': 'ext-missing-title' }, title, lead, h('ol', { class: 'hint' }, ...steps));
  const relabel = (): void => {
    title.textContent = t('ui.ext.missing.title');
    lead.textContent = t('ui.ext.missing.lead');
    steps.forEach((li, i) => {
      li.textContent = t(`ui.ext.missing.step${i + 1}`);
    });
  };
  relabel();
  host.replaceChildren(box);
  return { update() {}, relabel, destroy: () => box.remove() };
}

/** `hasKey`: without one a whole results page gives a single listing (said on screen). `granted`: the user allowed the sites. */
export function mountExtensionPanel(
  host: HTMLElement,
  opts: { hasKey: boolean; granted: boolean },
  actions: ExtensionPanelActions,
): ExtensionPanel {
  const title = h('h2', { id: 'ext-title', class: 'card__title' });
  const lead = h('p', { class: 'hint' });
  const scope = h('p', { id: 'ext-scope', class: 'hint' });
  const noKey = opts.hasKey ? null : h('p', { id: 'ext-nokey', class: 'hint' });
  const permission = opts.granted ? null : h('p', { id: 'ext-permission', class: 'form-error', role: 'note' });
  const openBtn = h('button', { id: 'ext-open', type: 'button', class: 'btn btn--primary', onclick: () => actions.open() });
  const readBtn = h('button', { id: 'ext-read', type: 'button', class: 'btn btn--primary', onclick: () => actions.read() });
  // Always in the page; only usable while there is something to stop.
  const stopBtn = h('button', { id: 'ext-stop', type: 'button', class: 'btn btn--ghost', onclick: () => actions.stop() });
  const status = h('p', { id: 'ext-status', class: 'hint', role: 'status', 'aria-live': 'polite' });
  // The visible countdown ticks every second; it is hidden from screen readers, which hear the status line once.
  const count = h('span', { id: 'ext-count', class: 'ext-panel__count', 'aria-hidden': 'true' });
  const error = h('p', { id: 'ext-error', class: 'form-error', role: 'alert' });
  const list = h('ul', { id: 'ext-tabs', class: 'ext-panel__tabs' });
  const box = h(
    'section',
    { id: 'ext-panel', class: 'card ext-panel', 'aria-labelledby': 'ext-title' },
    title,
    lead,
    scope,
    noKey,
    permission,
    h('div', { class: 'actions' }, openBtn, readBtn, stopBtn),
    h('div', { class: 'ext-panel__statusrow' }, status, count),
    error,
    list,
  );

  let last: SessionSnapshot = { phase: 'idle', countdown: 0, tabs: [] };
  let countdownStart = 0;

  function tabLine(tab: TabSnapshot): string {
    const parts = [`${tab.label} : ${t(`ui.ext.state.${tab.state}`)}`];
    if (tab.state === 'opened' && tab.home) parts.push(`(${t('ui.ext.home')})`);
    if (tab.state === 'read' && tab.chars !== undefined) parts.push(`(${t('ui.ext.chars', { n: fmt(tab.chars) })}${tab.truncated ? `, ${t('ui.ext.truncated')}` : ''})`);
    return parts.join(' ');
  }

  function statusText(s: SessionSnapshot): string {
    const opened = s.tabs.filter((x) => x.state !== 'idle' && x.state !== 'refused' && x.state !== 'failed').length;
    switch (s.phase) {
      case 'opening':
        return t('ui.ext.status.opening');
      case 'opened':
        return t('ui.ext.status.opened', { n: opened });
      case 'countdown':
        return t('ui.ext.status.countdown', { n: countdownStart || s.countdown });
      case 'reading':
        return t('ui.ext.status.reading');
      case 'done':
        return t('ui.ext.status.done', {
          read: s.tabs.filter((x) => x.state === 'read').length,
          other: s.tabs.filter((x) => OTHER_STATES.has(x.state)).length,
        });
      case 'cancelled':
        return t('ui.ext.status.cancelled');
      default:
        return t('ui.ext.status.idle');
    }
  }

  function render(): void {
    const s = last;
    title.textContent = t('ui.ext.title');
    lead.textContent = t('ui.ext.lead');
    scope.textContent = t('ui.ext.scope');
    if (noKey) noKey.textContent = t('ui.ext.noKey');
    if (permission) permission.textContent = t('ui.ext.permission');
    openBtn.textContent = t('ui.ext.open');
    const readAgain = s.tabs.some((x) => x.state === 'read' || x.state === 'released') || s.phase === 'done';
    readBtn.textContent = t(readAgain ? 'ui.ext.readAgain' : 'ui.ext.read');
    stopBtn.textContent = t('ui.ext.stop');
    const busy = s.phase === 'opening' || s.phase === 'countdown' || s.phase === 'reading';
    const stoppable = s.phase === 'countdown' || s.phase === 'reading';
    const readable = !busy && s.phase !== 'cancelled' && s.tabs.some((x) => ['opened', 'empty', 'login_wall', 'loading', 'failed', 'no_permission'].includes(x.state));
    openBtn.disabled = busy || s.phase === 'cancelled';
    readBtn.disabled = !readable;
    stopBtn.disabled = !stoppable;
    status.textContent = statusText(s);
    count.textContent = s.phase === 'countdown' ? `${s.countdown} s` : '';
    error.textContent = s.error ? t(`ui.ext.error.${s.error}`) : '';
    list.replaceChildren(...s.tabs.map((x) => h('li', { 'data-state': x.state }, tabLine(x))));
  }

  render();
  host.replaceChildren(box);
  return {
    update(s) {
      if (s.phase === 'countdown' && last.phase !== 'countdown') countdownStart = s.countdown;
      last = s;
      render();
    },
    relabel: render,
    destroy: () => box.remove(),
  };
}
