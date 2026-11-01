// Editor screen: Markdown source on one side, safe live preview on the other,
// and a count of the [À COMPLÉTER] / [TO COMPLETE] items still to fill.
import { t } from '../../i18n';
import { h } from '../dom';
import { countPlaceholders, nestUnderPageHeading, renderMarkdown } from '../markdown';
import type { ScreenView } from '../state';

export interface EditorActions {
  changed(text: string): void;
  download(): void;
  back(): void;
  restart(): void;
}

export function renderEditor(text: string, actions: EditorActions): ScreenView {
  const heading = h('h1', { id: 'editor-heading', class: 'screen__title' }, t('ui.editor.title'));
  const count = h('p', { id: 'todo-count', class: 'chip chip--todo', 'aria-live': 'polite' });
  const preview = h('div', {
    id: 'cv-preview',
    class: 'cv-sheet',
    role: 'region',
    'aria-label': t('ui.editor.preview'),
    tabindex: 0,
  });
  const source = h('textarea', {
    id: 'cv-editor',
    class: 'field field--area field--code',
    rows: 24,
    spellcheck: 'true',
    'aria-describedby': 'editor-hint',
    value: text,
  });

  function update(): void {
    const n = countPlaceholders(source.value);
    // aria-live: rewrite only when the count changes, not on every keystroke.
    const label = t('ui.editor.todo', { n });
    if (count.textContent !== label) count.textContent = label;
    count.classList.toggle('is-clear', n === 0);
    preview.replaceChildren(nestUnderPageHeading(renderMarkdown(source.value)));
  }
  source.addEventListener('input', () => {
    actions.changed(source.value);
    update();
  });

  const el = h(
    'section',
    { class: 'screen screen--editor', 'aria-labelledby': 'editor-heading' },
    h(
      'div',
      { class: 'screen__head' },
      heading,
      h('p', { id: 'editor-hint', class: 'screen__lead' }, t('ui.editor.hint')),
      count,
    ),
    h(
      'div',
      { class: 'editor' },
      h(
        'div',
        { class: 'editor__source card' },
        h('label', { for: 'cv-editor', class: 'label' }, t('ui.editor.source')),
        source,
      ),
      h(
        'div',
        { class: 'editor__preview' },
        h('p', { class: 'label', 'aria-hidden': 'true' }, t('ui.editor.preview')),
        preview,
      ),
    ),
    h(
      'div',
      { class: 'actions actions--end' },
      h('button', { id: 'download-pdf', type: 'button', class: 'btn btn--primary', onclick: () => actions.download() }, t('ui.results.download')),
      h('button', { id: 'back-to-results', type: 'button', class: 'btn btn--ghost', onclick: () => actions.back() }, t('ui.editor.back')),
      h('button', { id: 'start-over', type: 'button', class: 'btn btn--link', onclick: () => actions.restart() }, t('ui.results.restart')),
    ),
  );
  update();
  return { el, heading };
}
