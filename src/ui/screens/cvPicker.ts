// CV picker shared by both tabs: hidden file input, drop zone, status line with
// a remove button, and the "paste your CV" textarea. Ids are built from a prefix
// so two pickers can coexist ("cv" keeps the analysis form's original ids).
import { t } from '../../i18n';
import { cvStatus } from '../cvInput';
import { field, h } from '../dom';
import type { CvFileState } from '../state';

export interface CvPickerHost {
  cvFile?: CvFileState;
  cvText: string;
}

export interface CvPickerOpts {
  prefix: string;
  host: CvPickerHost;
  hasKey(): boolean;
  pickFile(file: File): void;
  removeFile(): void;
  /** The pasted text changed (host already updated). */
  edited(): void;
}

export interface CvPicker {
  nodes: HTMLElement[];
  refresh(): void;
}

export function renderCvPicker(o: CvPickerOpts): CvPicker {
  const p = o.prefix;
  const fileInput = h('input', {
    id: `${p}-file`,
    type: 'file',
    class: 'visually-hidden',
    accept: '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'aria-describedby': `${p}-drop-hint ${p}-status`,
    onchange: () => {
      const f = fileInput.files?.[0];
      if (f) o.pickFile(f);
      fileInput.value = '';
    },
  });
  const drop = h(
    'label',
    { for: `${p}-file`, class: 'dropzone' },
    h('span', { class: 'dropzone__icon', 'aria-hidden': 'true' }),
    h('span', { class: 'dropzone__title' }, t('ui.cv.drop')),
    h('span', { id: `${p}-drop-hint`, class: 'dropzone__hint' }, t('ui.cv.dropHint')),
    h('span', { class: 'btn btn--ghost dropzone__btn', 'aria-hidden': 'true' }, t('ui.cv.choose')),
  );
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('is-over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-over');
    const f = e.dataTransfer?.files?.[0];
    if (f) o.pickFile(f);
  });
  const status = h('p', { id: `${p}-status`, class: 'file-status', 'aria-live': 'polite' });
  const removeBtn = h(
    'button',
    { id: `${p}-remove`, type: 'button', class: 'btn btn--link', onclick: () => o.removeFile() },
    t('ui.cv.remove'),
  );
  const text = h('textarea', {
    id: `${p}-text`,
    class: 'field field--area',
    rows: 6,
    value: o.host.cvText,
    oninput: () => {
      o.host.cvText = text.value;
      o.edited();
    },
  });

  function refresh(): void {
    // Two pickers can share one host (analysis and jobs tabs): show the text typed in the other one.
    if (text.value !== o.host.cvText && text.ownerDocument.activeElement !== text) text.value = o.host.cvText;
    const s = cvStatus(o.host.cvFile, o.hasKey());
    status.textContent = s.text;
    status.className = `file-status${s.tone ? ` file-status--${s.tone}` : ''}`;
    // While reading, the same button cancels the read (a late result is ignored).
    removeBtn.hidden = !o.host.cvFile;
    const label = t(o.host.cvFile?.status === 'reading' ? 'ui.cv.cancel' : 'ui.cv.remove');
    if (removeBtn.textContent !== label) removeBtn.textContent = label;
  }

  return {
    nodes: [
      fileInput,
      drop,
      h('div', { class: 'file-row' }, status, removeBtn),
      h('p', { class: 'divider' }, h('span', {}, t('ui.cv.or'))),
      field(`${p}-text`, t('ui.cv.paste'), text, t('ui.cv.pasteHint')),
    ],
    refresh,
  };
}
