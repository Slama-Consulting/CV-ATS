import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALLOWED_SITES, allPermissionPatterns, checkOpenUrl, entryFor, matchesPanelOrigin } from '../../extension/lib/hosts.js';
import { buildSearchUrl, DEFAULT_SOURCES } from '../../src/search/sources';

describe('site table', () => {
  it('agrees with the manifest permissions', () => {
    const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
    expect([...manifest.optional_host_permissions].sort()).toEqual(allPermissionPatterns().sort());
    expect(manifest.permissions).toEqual(['scripting', 'storage']);
    expect(JSON.stringify(manifest)).not.toContain('<all_urls>');
    expect(ALLOWED_SITES.length).toBeGreaterThan(10);
  });

  it('accepts every address the panel builds for a link source (search page or home page)', () => {
    for (const s of DEFAULT_SOURCES) {
      if (s.kind === 'engine') continue;
      const url = buildSearchUrl(s, ['développeur android']) ?? s.homeUrl!;
      expect(checkOpenUrl(url), s.id).toMatchObject({ ok: true });
    }
  });

  it('matches hosts exactly (www ignored), paths on a segment boundary', () => {
    expect(entryFor('www.malt.fr', '/s')?.site).toBe('malt.fr');
    expect(entryFor('fr.indeed.com', '/jobs')?.site).toBe('indeed.com');
    expect(entryFor('fr.indeed.com', '/jobsXYZ')).toBeUndefined();
    expect(entryFor('fr.indeed.com', '/jobs/x')?.site).toBe('indeed.com');
    expect(entryFor('evilmalt.fr', '/s')).toBeUndefined();
    expect(entryFor('malt.fr.evil.com', '/s')).toBeUndefined();
    expect(entryFor('login.malt.fr', '/s')).toBeUndefined(); // no sub-domain trusted by default
  });
});

describe('checkOpenUrl (the extension own table, nothing trusted from the panel)', () => {
  it('accepts a search/list address', () => {
    expect(checkOpenUrl('https://fr.indeed.com/jobs?q=dev')).toEqual({ ok: true, url: 'https://fr.indeed.com/jobs?q=dev', host: 'fr.indeed.com', site: 'indeed.com' });
    expect(checkOpenUrl('https://www.malt.fr/')).toMatchObject({ ok: true });
  });
  it.each([
    ['http://fr.indeed.com/jobs', 'not_https'],
    ['javascript:alert(1)', 'not_https'],
    ['file:///c:/x', 'not_https'],
    ['not a url', 'bad_url'],
    ['https://user:pw@fr.indeed.com/jobs', 'credentials'],
    ['https://fr.indeed.com:8443/jobs', 'port'],
    ['https://evil.example/jobs', 'host_not_allowed'],
    ['https://127.0.0.1/', 'host_not_allowed'],
    ['https://malt.fr.evil.com/s', 'host_not_allowed'],
    // allowed site, forbidden path: the logged-in account pages
    ['https://www.linkedin.com/messaging/', 'path_not_allowed'],
    ['https://www.linkedin.com/in/someone', 'path_not_allowed'],
    ['https://www.upwork.com/ab/messages/', 'path_not_allowed'],
    ['https://www.malt.fr/dashboard', 'path_not_allowed'],
    ['https://www.malt.fr/profile/x', 'path_not_allowed'],
    ['https://fr.indeed.com/account/view', 'path_not_allowed'],
    ['https://fr.indeed.com/jobsXYZ', 'path_not_allowed'],
    ['https://fr.indeed.com/jobs/../account', 'path_not_allowed'], // the parser resolves the dots first
    ['https://fr.indeed.com/%2e%2e/account', 'path_not_allowed'],
  ])('refuses %s (%s)', (url, reason) => {
    expect(checkOpenUrl(url)).toEqual({ ok: false, reason });
  });
});

describe('matchesPanelOrigin (scheme, host and port)', () => {
  const pats = ['http://localhost:5173/*', 'http://127.0.0.1:8787/*'];
  it('accepts the pinned origins', () => {
    expect(matchesPanelOrigin('http://localhost:5173/', pats)).toBe(true);
    expect(matchesPanelOrigin('http://127.0.0.1:8787/#x', pats)).toBe(true);
  });
  it.each([
    'http://localhost:3000/',
    'http://localhost/',
    'http://localhost:51730/',
    'http://127.0.0.1:5173/',
    'https://localhost:5173/',
    'http://localhost.evil.com:5173/',
    'http://evil.com/localhost',
    'garbage',
    'file:///x',
  ])('refuses %s', (u) => {
    expect(matchesPanelOrigin(u, pats)).toBe(false);
  });
  it('supports a production origin added to the manifest', () => {
    expect(matchesPanelOrigin('https://me.github.io/site-cv/', ['https://me.github.io/*'])).toBe(true);
    expect(matchesPanelOrigin('https://me.github.io:8443/', ['https://me.github.io/*'])).toBe(false);
    expect(matchesPanelOrigin('https://other.github.io/', ['https://me.github.io/*'])).toBe(false);
  });
  it('the manifest pins ports and no wildcard host', () => {
    const m = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
    for (const p of m.content_scripts[0].matches as string[]) expect(p).toMatch(/^https?:\/\/[a-z0-9.-]+:\d+\/\*$/);
  });
});
