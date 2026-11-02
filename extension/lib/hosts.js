// Which sites the extension may open and read, and which pages may talk to it.
// ALLOWED_SITES is the extension's own allowlist: a site that is not here is never
// opened or read, whatever the panel asks. Adding a site = add it here AND in
// manifest.json "optional_host_permissions" (tests/extension/hosts.test.ts checks
// that the two lists agree).

export const ALLOWED_SITES = Object.freeze([
  'malt.fr',
  'malt.com',
  'welcometothejungle.com',
  'upwork.com',
  'linkedin.com',
  'fiverr.com',
  'freelancer.com',
  'apec.fr',
  'indeed.com',
  'lehibou.com',
  'comet.co',
  'freelancerepublik.com',
  'cremedelacreme.io',
  'pylote.io',
  'free-work.com',
  'codeur.com',
]);

/** Lower case, no trailing dot, no leading "www.". */
export function normalizeHost(host) {
  return String(host).toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
}

function sameOrSub(host, base) {
  return host === base || host.endsWith(`.${base}`);
}

/** The allowlist entry that covers this host, or undefined. */
export function allowedSiteOf(host) {
  const h = normalizeHost(host);
  return ALLOWED_SITES.find((s) => sameOrSub(h, s));
}

export function hostInList(host, list) {
  const h = normalizeHost(host);
  return list.some((x) => sameOrSub(h, normalizeHost(x)));
}

/** Match pattern asked from the user for one allowlist entry. */
export function permissionPattern(site) {
  return `https://*.${site}/*`;
}

export function allPermissionPatterns() {
  return ALLOWED_SITES.map(permissionPattern);
}

/**
 * Checks an address the panel wants opened. https only, no credentials, no port,
 * host in the catalogue the panel sent AND in the allowlist.
 * @returns {{ok:true,url:string,host:string}|{ok:false,reason:string}}
 */
export function checkOpenUrl(raw, catalogueHosts) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: 'bad_url' };
  }
  if (u.protocol !== 'https:') return { ok: false, reason: 'not_https' };
  if (u.username || u.password) return { ok: false, reason: 'credentials' };
  if (u.port) return { ok: false, reason: 'port' };
  if (!allowedSiteOf(u.hostname)) return { ok: false, reason: 'host_not_allowed' };
  if (!hostInList(u.hostname, catalogueHosts)) return { ok: false, reason: 'host_not_in_catalogue' };
  return { ok: true, url: u.href, host: u.hostname };
}

/**
 * Is this address a page the extension may talk to? `patterns` are the manifest's
 * match patterns for the panel ("http://localhost/*"): scheme and host are compared,
 * the port is free (as in Chrome's own matching).
 */
export function matchesPanelOrigin(url, patterns) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return patterns.some((p) => {
    const m = /^(https?|\*):\/\/([^/]+)\/.*$/.exec(p);
    if (!m) return false;
    const scheme = m[1];
    const hostPattern = m[2];
    if (scheme === '*' ? u.protocol !== 'http:' && u.protocol !== 'https:' : `${scheme}:` !== u.protocol) return false;
    if (hostPattern === '*') return true;
    if (hostPattern.startsWith('*.')) return sameOrSub(u.hostname, hostPattern.slice(2));
    return u.hostname === hostPattern;
  });
}
