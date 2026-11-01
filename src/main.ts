import './ui/styles.css';
import { createApp, registerModelCvScreen } from './ui/app';
import { h } from './ui/dom';
import { t } from './i18n';

// The model-CV screen is loaded on first use (separate chunk). A loading line
// fills the panel meanwhile, so the tab never mounts twice.
registerModelCvScreen((root, ctx) => {
  let cleanup: (() => void) | undefined;
  let gone = false;
  root.replaceChildren(h('p', { class: 'card soon', role: 'status' }, t('ui.model.loading')));
  void import('./ui/screens/modelcv').then((m) => {
    if (!gone) cleanup = m.mountModelCv(root, ctx);
  });
  return () => {
    gone = true;
    cleanup?.();
  };
});
createApp(document.getElementById('app')!);
