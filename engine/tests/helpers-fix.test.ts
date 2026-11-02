import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAllowedHost, shouldBlockRequest } from '../src/browser';
import { describeError, realSleep } from '../src/sources/freework';

describe('third-party hosts', () => {
  it('aborts trackers and bundles, keeps free-work.com and its subdomains', () => {
    expect(shouldBlockRequest('script', 'https://www.googletagmanager.com/gtm.js')).toBe(true);
    expect(shouldBlockRequest('xhr', 'https://tracker.example.com/collect')).toBe(true);
    expect(shouldBlockRequest('script', 'https://free-work.com.evil.example/x.js')).toBe(true);
    expect(shouldBlockRequest('document', 'https://evilfree-work.com/')).toBe(true);
    expect(shouldBlockRequest('document', 'https://www.free-work.com/fr/tech-it/jobs?query=a')).toBe(false);
    expect(shouldBlockRequest('script', 'https://statics.free-work.com/a.js')).toBe(false);
    expect(shouldBlockRequest('image', 'https://www.free-work.com/a.png')).toBe(true);
    expect(isAllowedHost('not a url')).toBe(false);
  });
});

describe('per-site host allowlist', () => {
  const codeur = ['codeur.com'];
  it('Codeur.com reading contacts codeur.com and its subdomains only, not free-work.com', () => {
    expect(shouldBlockRequest('document', 'https://www.codeur.com/projects', codeur)).toBe(false);
    expect(shouldBlockRequest('script', 'https://assets.codeur.com/a.js', codeur)).toBe(false);
    expect(shouldBlockRequest('document', 'https://www.free-work.com/', codeur)).toBe(true);
    expect(shouldBlockRequest('script', 'https://codeur.com.evil.example/x.js', codeur)).toBe(true);
    expect(shouldBlockRequest('script', 'https://www.google-analytics.com/a.js', codeur)).toBe(true);
    expect(shouldBlockRequest('image', 'https://assets.codeur.com/a.png', codeur)).toBe(true);
  });
  it('the default stays Free-Work', () => {
    expect(isAllowedHost('https://www.free-work.com/')).toBe(true);
    expect(isAllowedHost('https://www.codeur.com/')).toBe(false);
  });
});

describe('describeError', () => {
  it('maps a missing browser, keeps other messages short', () => {
    expect(describeError(new Error("Executable doesn't exist at X"))).toBe("Chromium n'est pas installé : npx playwright install chromium");
    expect(describeError(new Error('net::ERR_NAME_NOT_RESOLVED\nstack'))).toBe('net::ERR_NAME_NOT_RESOLVED');
    expect(describeError('x'.repeat(1000))).toHaveLength(300);
  });
});

describe('realSleep', () => {
  afterEach(() => vi.useRealTimers());
  it('waits about the requested time', async () => {
    vi.useFakeTimers();
    let done = false;
    const p = realSleep(1000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(done).toBe(true);
  });
  it('resolves early on abort, and at once if already aborted', async () => {
    vi.useFakeTimers();
    const ctl = new AbortController();
    let done = false;
    const p = realSleep(60_000, ctl.signal).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(10);
    expect(done).toBe(false);
    ctl.abort();
    await p;
    expect(done).toBe(true);
    await realSleep(60_000, ctl.signal);
  });
});

describe('package pin', () => {
  it('playwright is pinned to an exact version', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'));
    expect(pkg.dependencies.playwright).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
