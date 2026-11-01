import { defineConfig, type Plugin } from 'vitest/config';

/**
 * Dev server only: the CSP in index.html allows connect-src to the Anthropic API
 * alone, which would block Vite's hot-reload websocket. `vite build` never runs
 * this plugin, so the built site ships the strict policy unchanged.
 */
function devCspForHmr(): Plugin {
  return {
    name: 'dev-csp-hmr',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace('connect-src https://api.anthropic.com', 'connect-src https://api.anthropic.com ws: wss:');
    },
  };
}

// Relative asset URLs work on any static host and under any sub-path. A GitHub Pages
// project site can pin an absolute path instead: BASE_PATH=/repo-name/ npm run build.
const base = process.env.BASE_PATH?.trim() || './';

export default defineConfig({
  base,
  plugins: [devCspForHmr()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup/pdfjsNode.ts'],
  },
});
