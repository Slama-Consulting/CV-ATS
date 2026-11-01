import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { devCspForHmr } from '../../vite.config';

function cspOf(html: string): string {
  return /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i.exec(html)?.[1] ?? '';
}
function directive(csp: string, name: string): string | undefined {
  return csp
    .split(';')
    .map((d) => d.trim())
    .find((d) => d === name || d.startsWith(`${name} `));
}

const SRC = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
const DIST = resolve(__dirname, '../../dist/index.html');

describe('index.html CSP', () => {
  const csp = cspOf(SRC);

  it('has exactly one CSP meta', () => {
    expect(SRC.match(/http-equiv="Content-Security-Policy"/gi)).toHaveLength(1);
    expect(csp).not.toBe('');
  });

  it("connect-src is exactly 'self' plus the Anthropic API", () => {
    expect(directive(csp, 'connect-src')).toBe("connect-src 'self' https://api.anthropic.com");
  });

  it("script-src stays exactly 'self'", () => {
    expect(directive(csp, 'script-src')).toBe("script-src 'self'");
  });

  it('is exactly the previous policy with only connect-src changed', () => {
    expect(csp).toBe(
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://api.anthropic.com; object-src 'none'; base-uri 'none'; form-action 'none'",
    );
  });

  it('never allows websockets, wildcards, http: or eval in the shipped policy', () => {
    expect(csp).not.toMatch(/\bwss?:/);
    expect(csp).not.toContain('*');
    expect(csp).not.toMatch(/\bhttp:/);
    expect(csp).not.toMatch(/unsafe-eval/);
  });
});

describe('dev-only CSP plugin', () => {
  it('adds ws: wss: to connect-src and changes nothing else', async () => {
    const plugin = devCspForHmr();
    expect(plugin.apply).toBe('serve');
    const out = (plugin.transformIndexHtml as (html: string) => string)(SRC);
    expect(directive(cspOf(out), 'connect-src')).toBe("connect-src 'self' https://api.anthropic.com ws: wss:");
    expect(out.replace('anthropic.com ws: wss:;', 'anthropic.com;')).toBe(SRC);
  });
});

describe('built output', () => {
  it.skipIf(!existsSync(DIST))('carries the strict policy, without ws:', () => {
    const csp = cspOf(readFileSync(DIST, 'utf8'));
    expect(directive(csp, 'connect-src')).toBe("connect-src 'self' https://api.anthropic.com");
    expect(directive(csp, 'script-src')).toBe("script-src 'self'");
    expect(csp).not.toMatch(/\bwss?:/);
  });

  if (!existsSync(DIST)) {
    it('(dist/index.html is absent: run `npm run build` to enable the built-output assertion)', () => {
      expect(existsSync(DIST)).toBe(false);
    });
  }
});
