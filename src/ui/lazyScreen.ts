// Mounts a screen whose code is loaded on demand (separate chunk).
// Loading: a status line. Failure (offline, stale deploy): a localized message
// and a Retry button that re-runs the loader. A cleanup called at any point
// (loading, failed, mounted) stops everything: nothing mounts afterwards.
import { t } from '../i18n';
import type { AppContext, ModelCvMount } from './app';
import { h } from './dom';

export type ScreenLoader = () => Promise<ModelCvMount>;

export function mountLazy(root: HTMLElement, load: ScreenLoader, ctx: AppContext): () => void {
  let gone = false;
  let cleanup: (() => void) | void;

  function attempt(): void {
    root.replaceChildren(h('p', { class: 'card soon', role: 'status' }, t('ui.model.loading')));
    load()
      .then((mount) => {
        if (gone) return;
        cleanup = mount(root, ctx);
      })
      .catch(() => {
        // Covers a failed import and a mount that throws: never an unhandled rejection.
        if (gone) return;
        const retry = h('button', { type: 'button', class: 'btn btn--primary', onclick: () => attempt() }, t('ui.model.retry'));
        root.replaceChildren(
          h(
            'div',
            { class: 'card soon', role: 'alert' },
            h('p', { class: 'soon__text' }, t('ui.model.loadFailed')),
            h('div', { class: 'actions lazy-actions' }, retry),
          ),
        );
      });
  }

  attempt();
  return () => {
    gone = true;
    cleanup?.();
    cleanup = undefined;
  };
}
