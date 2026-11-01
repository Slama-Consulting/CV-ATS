// Running screen: the animated scene, the writer's questions form, and the
// "see results" step. Questions come from the model: textContent only.
import { t } from '../../i18n';
import type { Question } from '../../pipeline/pipeline';
import { h } from '../dom';
import type { ScreenView } from '../state';

export interface RunningView extends ScreenView {
  sceneRoot: HTMLElement;
  askQuestions(questions: Question[]): Promise<Record<string, string>>;
  showDone(onSee: () => void): void;
  showFailed(onRestart: () => void): void;
  /** Re-applies the static texts after a language change (the scene is kept). */
  relabel(): void;
}

/** `onCancel` (Cancel button, visible while the analysis runs) goes back to the input screen. */
export function renderRunning(partial: boolean, onCancel?: () => void): RunningView {
  const heading = h('h1', { id: 'running-heading', class: 'screen__title' });
  const intro = h('p', { class: 'screen__lead' });
  const sceneRoot = h('div', { class: 'scene-host' });
  const panel = h('div', { class: 'run-panel' });
  const cancel = h('button', { id: 'cancel-run', type: 'button', class: 'btn btn--ghost run-cancel', onclick: () => onCancel?.() });
  const el = h(
    'section',
    { class: 'screen screen--running', 'aria-labelledby': 'running-heading' },
    h('div', { class: 'screen__head run-head' }, h('div', {}, heading, intro), cancel),
    sceneRoot,
    panel,
  );

  const labels: Array<() => void> = [];
  const label = (node: HTMLElement, key: string) => {
    const apply = () => {
      node.textContent = t(key);
    };
    apply();
    labels.push(apply);
  };
  const relabelHead = () => {
    heading.textContent = t('ui.run.title');
    intro.textContent = partial ? `${t('ui.run.intro')} ${t('ui.run.introPartial')}` : t('ui.run.intro');
  };
  relabelHead();
  label(cancel, 'ui.run.cancel');
  cancel.hidden = !onCancel;

  function askQuestions(questions: Question[]): Promise<Record<string, string>> {
    return new Promise((resolve) => {
      const inputs: Array<{ id: string; input: HTMLInputElement }> = [];
      const title = h('h2', { id: 'questions-title', class: 'card__title' });
      const lead = h('p', { class: 'hint' });
      const send = h('button', { type: 'submit', class: 'btn btn--primary' });
      const skip = h('button', { id: 'questions-skip', type: 'button', class: 'btn btn--ghost' });
      label(title, 'ui.questions.title');
      label(lead, 'ui.questions.intro');
      label(send, 'ui.questions.send');
      label(skip, 'ui.questions.skip');
      const form = h('form', { id: 'questions-form', class: 'card questions', 'aria-labelledby': 'questions-title', novalidate: true }, title, lead);
      questions.forEach((q, i) => {
        const id = `question-${i}`;
        const input = h('input', { id, type: 'text', class: 'field', autocomplete: 'off' });
        inputs.push({ id: q.id, input });
        form.appendChild(h('div', { class: 'field-group' }, h('label', { for: id, class: 'label' }, q.question), input));
      });
      form.appendChild(h('div', { class: 'actions' }, send, skip));

      const done = (answers: Record<string, string>) => {
        form.remove();
        resolve(answers);
      };
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const answers: Record<string, string> = {};
        for (const { id, input } of inputs) {
          const v = input.value.trim();
          if (v) answers[id] = v;
        }
        done(answers);
      });
      skip.addEventListener('click', () => done({}));
      panel.replaceChildren(form);
      // The scene fills the screen, so the form lands below the fold: bring it in view.
      const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      (inputs[0]?.input ?? send).focus({ preventScroll: true });
      form.scrollIntoView?.({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    });
  }

  function showDone(onSee: () => void): void {
    cancel.hidden = true;
    const msg = h('p', { class: 'run-done__msg' });
    const btn = h('button', { id: 'see-results', type: 'button', class: 'btn btn--primary', onclick: onSee });
    label(msg, 'ui.run.done');
    label(btn, 'ui.run.seeResults');
    panel.replaceChildren(h('div', { class: 'card run-done', role: 'status' }, msg, btn));
    btn.focus();
  }

  function showFailed(onRestart: () => void): void {
    cancel.hidden = true;
    const msg = h('p', { class: 'form-error' });
    const btn = h('button', { id: 'start-over', type: 'button', class: 'btn btn--ghost', onclick: onRestart });
    label(msg, 'ui.run.failed');
    label(btn, 'ui.results.restart');
    panel.replaceChildren(h('div', { class: 'card run-done', role: 'alert' }, msg, btn));
  }

  return {
    el,
    heading,
    sceneRoot,
    askQuestions,
    showDone,
    showFailed,
    relabel() {
      relabelHead();
      for (const apply of labels) apply();
    },
  };
}
