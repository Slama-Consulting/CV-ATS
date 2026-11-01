import { defineConfig, type Plugin } from 'vitest/config';

/**
 * Dev server only: the CSP in index.html allows connect-src to 'self' and the
 * Anthropic API only, which would block Vite's hot-reload websocket. `vite build` never runs
 * this plugin, so the built site ships the strict policy unchanged.
 */
export function devCspForHmr(): Plugin {
  return {
    name: 'dev-csp-hmr',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace("connect-src 'self' https://api.anthropic.com", "connect-src 'self' https://api.anthropic.com ws: wss:");
    },
  };
}

/**
 * Relative asset URLs ('./', the default) work on any static host and under any
 * sub-path. A GitHub Pages project site can pin an absolute path instead:
 * BASE_PATH=/repo-name/ npm run build. Any value is normalised to a leading and a
 * trailing slash ('repo', '/repo', 'repo/' -> '/repo/'); a full URL only gets the
 * trailing slash; './' (or an empty value) stays relative.
 */
export function normalizeBase(raw: string | undefined): string {
  const v = (raw ?? '').trim();
  if (v === '' || v === '.' || v === './') return './';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return v.endsWith('/') ? v : `${v}/`;
  const inner = v.replace(/^\/+|\/+$/g, '');
  return inner ? `/${inner}/` : '/';
}

const base = normalizeBase(process.env.BASE_PATH);

export default defineConfig({
  base,
  plugins: [devCspForHmr()],
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup/pdfjsNode.ts'],
  },
});
