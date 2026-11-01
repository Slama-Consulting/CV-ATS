// Editor screen: Markdown source on one side, safe live preview on the other,
// and a count of the [À COMPLÉTER] / [TO COMPLETE] items still to fill.
// `markdownEditor` holds the reusable pieces (also used by the dossiers screen).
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

export interface MarkdownEditorOptions {
  sourceId: string;
  countId?: string;
  previewId?: string;
  /** Accessible name of the preview region. */
  previewLabel: string;
  text: string;
  rows?: number;
  describedBy?: string;
  /** Extra classes of the textarea, of the preview and of the counter. */
  sourceClass?: string;
  previewClass?: string;
  countClass?: string;
  changed(text: string): void;
}

export interface MarkdownEditor {
  source: HTMLTextAreaElement;
  preview: HTMLElement;
  /** The [À COMPLÉTER] counter (aria-live, rewritten only when the count changes). */
  count: HTMLElement;
  update(): void;
}

/**
 * A Markdown textarea, its safe live preview (renderMarkdown, nested under the page heading) and
 * the placeholder counter. Model text never goes through anything but renderMarkdown.
 */
export function markdownEditor(o: MarkdownEditorOptions): MarkdownEditor {
  const count = h('p', { id: o.countId, class: `chip chip--todo${o.countClass ? ` ${o.countClass}` : ''}`, 'aria-live': 'polite' });
  const preview = h('div', {
    id: o.previewId,
    class: `cv-sheet${o.previewClass ? ` ${o.previewClass}` : ''}`,
    role: 'region',
    'aria-label': o.previewLabel,
    tabindex: 0,
  });
  const source = h('textarea', {
    id: o.sourceId,
    class: `field field--area field--code${o.sourceClass ? ` ${o.sourceClass}` : ''}`,
    rows: o.rows ?? 24,
    spellcheck: 'true',
    'aria-describedby': o.describedBy,
    value: o.text,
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
    o.changed(source.value);
    update();
  });
  update();
  return { source, preview, count, update };
}

export function renderEditor(text: string, actions: EditorActions): ScreenView {
  const heading = h('h1', { id: 'editor-heading', class: 'screen__title' }, t('ui.editor.title'));
  const { source, preview, count } = markdownEditor({
    sourceId: 'cv-editor',
    countId: 'todo-count',
    previewId: 'cv-preview',
    previewLabel: t('ui.editor.preview'),
    text,
    describedBy: 'editor-hint',
    changed: (v) => actions.changed(v),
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
  return { el, heading };
}
