import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALLOWED_SITES, allPermissionPatterns, allowedSiteOf, checkOpenUrl, hostInList, matchesPanelOrigin } from '../../extension/lib/hosts.js';
import { DEFAULT_SOURCES } from '../../src/search/sources';

describe('allowlist', () => {
  it('agrees with the manifest permissions', () => {
    const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
    expect([...manifest.optional_host_permissions].sort()).toEqual(allPermissionPatterns().sort());
    expect(manifest.permissions).toEqual(['scripting', 'storage']);
    expect(JSON.stringify(manifest)).not.toContain('<all_urls>');
  });

  it('covers every catalogue site the panel can ask the extension to open', () => {
    for (const s of DEFAULT_SOURCES) {
      if (s.kind === 'engine') continue;
      const u = new URL(s.urlTemplate ?? s.homeUrl!);
      expect(allowedSiteOf(u.hostname), s.id).toBeDefined();
    }
  });

  it('matches sub-domains on a dot boundary only', () => {
    expect(allowedSiteOf('www.malt.fr')).toBe('malt.fr');
    expect(allowedSiteOf('fr.indeed.com')).toBe('indeed.com');
    expect(allowedSiteOf('evilmalt.fr')).toBeUndefined();
    expect(allowedSiteOf('malt.fr.evil.com')).toBeUndefined();
    expect(ALLOWED_SITES.length).toBeGreaterThan(10);
  });
});

describe('checkOpenUrl', () => {
  const cat = ['www.malt.fr', 'fr.indeed.com'];
  it('accepts an https address in both lists', () => {
    expect(checkOpenUrl('https://fr.indeed.com/jobs?q=dev', cat)).toEqual({ ok: true, url: 'https://fr.indeed.com/jobs?q=dev', host: 'fr.indeed.com' });
    expect(checkOpenUrl('https://malt.fr/', cat).ok).toBe(true); // www. is ignored
  });
  it.each([
    ['http://fr.indeed.com/', 'not_https'],
    ['javascript:alert(1)', 'not_https'],
    ['file:///c:/x', 'not_https'],
    ['not a url', 'bad_url'],
    ['https://user:pw@fr.indeed.com/', 'credentials'],
    ['https://fr.indeed.com:8443/', 'port'],
    ['https://evil.example/', 'host_not_allowed'],
    ['https://127.0.0.1/', 'host_not_allowed'],
    ['https://malt.fr.evil.com/', 'host_not_allowed'],
    ['https://www.linkedin.com/jobs', 'host_not_in_catalogue'], // allowlisted, but not in what the panel sent
  ])('refuses %s (%s)', (url, reason) => {
    expect(checkOpenUrl(url, cat)).toEqual({ ok: false, reason });
  });
  it('a catalogue entry alone never opens a site outside the allowlist', () => {
    expect(checkOpenUrl('https://evil.example/', ['evil.example'])).toEqual({ ok: false, reason: 'host_not_allowed' });
  });
  it('hostInList ignores case and www', () => {
    expect(hostInList('WWW.Malt.FR', ['malt.fr'])).toBe(true);
  });
});

describe('matchesPanelOrigin', () => {
  const pats = ['http://localhost/*', 'http://127.0.0.1/*'];
  it('accepts the panel pages on any port', () => {
    expect(matchesPanelOrigin('http://localhost:5173/', pats)).toBe(true);
    expect(matchesPanelOrigin('http://127.0.0.1:8787/#x', pats)).toBe(true);
  });
  it.each(['https://localhost/', 'http://localhost.evil.com/', 'http://evil.com/localhost', 'http://127.0.0.2/', 'garbage', 'file:///x'])('refuses %s', (u) => {
    expect(matchesPanelOrigin(u, pats)).toBe(false);
  });
  it('supports a production pattern added to the manifest', () => {
    expect(matchesPanelOrigin('https://me.github.io/site-cv/', ['https://me.github.io/*'])).toBe(true);
    expect(matchesPanelOrigin('https://other.github.io/', ['https://me.github.io/*'])).toBe(false);
    expect(matchesPanelOrigin('https://a.example.com/', ['https://*.example.com/*'])).toBe(true);
  });
});
