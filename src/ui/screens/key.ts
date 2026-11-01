// API key panel: password field, opt-in "remember", key test, privacy note and
// the no-key (partial mode) banner. The key itself is never logged or put in a URL.
import { t } from '../../i18n';
import { h } from '../dom';
import type { AppState } from '../state';

export interface KeyActions {
  setKey(value: string): void;
  setRemember(on: boolean): void;
  test(): void;
}

export interface KeyPanel {
  el: HTMLElement;
  /** The key field (the host form blocks implicit submission from it). */
  input: HTMLInputElement;
  refresh(): void;
}

export function renderKeyPanel(state: AppState, actions: KeyActions): KeyPanel {
  const input = h('input', {
    id: 'api-key',
    type: 'password',
    class: 'field',
    autocomplete: 'off',
    spellcheck: 'false',
    autocapitalize: 'off',
    'aria-describedby': 'api-key-hint',
    value: state.key,
    oninput: () => actions.setKey(input.value),
  });
  const remember = h('input', {
    id: 'remember-key',
    type: 'checkbox',
    checked: state.remember,
    'aria-describedby': 'remember-key-hint',
    onchange: () => actions.setRemember(remember.checked),
  });
  const testBtn = h(
    'button',
    { id: 'test-key', type: 'button', class: 'btn btn--ghost', onclick: () => actions.test() },
    t('ui.key.test'),
  );
  const status = h('p', { id: 'key-status', class: 'key-status', 'aria-live': 'polite' });
  const banner = h('p', { id: 'no-key-banner', class: 'note note--warn' }, t('ui.key.noKey'));

  const el = h(
    'fieldset',
    { class: 'form-step key-panel' },
    h('legend', { class: 'form-step__title' }, h('span', { class: 'step-num', 'aria-hidden': 'true' }, '3'), t('ui.key.legend')),
    h('p', { class: 'note note--info privacy' }, t('ui.key.privacy')),
    h(
      'div',
      { class: 'field-group' },
      h('label', { for: 'api-key', class: 'label' }, t('ui.key.label')),
      h('div', { class: 'key-row' }, input, testBtn),
      h('p', { id: 'api-key-hint', class: 'hint' }, t('ui.key.hint')),
      status,
    ),
    h(
      'div',
      { class: 'check' },
      remember,
      h(
        'div',
        {},
        h('label', { for: 'remember-key' }, t('ui.key.remember')),
        h('p', { id: 'remember-key-hint', class: 'hint' }, t('ui.key.rememberHint')),
      ),
    ),
    banner,
  );

  function refresh(): void {
    banner.hidden = state.key.trim() !== '';
    const s = state.keyStatus;
    status.textContent = s ? t(s.msg.key, s.msg.vars) : '';
    status.className = `key-status${s ? ` key-status--${s.tone}` : ''}`;
    testBtn.disabled = s?.tone === 'busy';
  }
  refresh();
  return { el, input, refresh };
}
