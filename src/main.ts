import './ui/styles.css';
import { createApp, registerModelCvScreen } from './ui/app';
import { mountLazy } from './ui/lazyScreen';

// The model-CV screen is loaded on first use (separate chunk); mountLazy shows a
// loading line, then the screen, or an error with Retry if the chunk fails.
registerModelCvScreen((root, ctx) =>
  mountLazy(root, () => import('./ui/screens/modelcv').then((m) => m.mountModelCv), ctx),
);
createApp(document.getElementById('app')!);
