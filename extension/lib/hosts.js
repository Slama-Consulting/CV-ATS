// Which pages the extension may open and read, and which pages may talk to it.
//
// SITE_TABLE is the extension's OWN table: for each site, the exact hosts and the path
// prefixes of its search/list pages (the shapes of src/search/sources.ts). The panel sends
// an address; it is accepted only if its host AND path are in this table. A page on the
// panel's origin therefore cannot make the extension open or read an account page, a
// message box or any other path of a site where the user is logged in.
//
// Adding a site = add it here AND in manifest.json "optional_host_permissions"
// (tests/extension/hosts.test.ts checks that the two agree).
//
// Path rules: { exact: '/' } matches that path only; { prefix: '/jobs' } matches '/jobs'
// and '/jobs/...' (segment boundary, never '/jobsXYZ'). The paths of the sites whose search
// address could not be verified (home page only in the catalogue) are the usual list pages
// of those sites, NOT checked on the live sites: see README, manual checks.

export const SITE_TABLE = Object.freeze([
  { site: 'malt.fr', hosts: ['malt.fr'], paths: [{ exact: '/' }, { prefix: '/s' }, { prefix: '/search' }] },
  { site: 'malt.com', hosts: ['malt.com'], paths: [{ exact: '/' }, { prefix: '/s' }, { prefix: '/search' }] },
  { site: 'welcometothejungle.com', hosts: ['welcometothejungle.com'], paths: [{ prefix: '/fr/jobs' }, { prefix: '/en/jobs' }] },
  { site: 'upwork.com', hosts: ['upwork.com'], paths: [{ prefix: '/nx/search/jobs' }] },
  { site: 'linkedin.com', hosts: ['linkedin.com'], paths: [{ prefix: '/jobs/search' }] },
  { site: 'fiverr.com', hosts: ['fiverr.com'], paths: [{ exact: '/' }, { prefix: '/search' }, { prefix: '/categories' }] },
  { site: 'freelancer.com', hosts: ['freelancer.com', 'fr.freelancer.com'], paths: [{ prefix: '/jobs' }] },
  { site: 'apec.fr', hosts: ['apec.fr'], paths: [{ prefix: '/candidat/recherche-emploi.html/emploi' }] },
  { site: 'indeed.com', hosts: ['fr.indeed.com'], paths: [{ prefix: '/jobs' }] },
  { site: 'lehibou.com', hosts: ['lehibou.com'], paths: [{ prefix: '/recherche/annonces' }, { prefix: '/annonces' }] },
  { site: 'comet.co', hosts: ['comet.co'], paths: [{ exact: '/' }] },
  { site: 'freelancerepublik.com', hosts: ['freelancerepublik.com'], paths: [{ exact: '/' }] },
  { site: 'cremedelacreme.io', hosts: ['cremedelacreme.io'], paths: [{ exact: '/' }] },
  { site: 'pylote.io', hosts: ['pylote.io'], paths: [{ exact: '/' }] },
  { site: 'free-work.com', hosts: ['free-work.com'], paths: [{ prefix: '/fr/tech-it/jobs' }] },
  { site: 'codeur.com', hosts: ['codeur.com'], paths: [{ prefix: '/projects' }] },
]);

export const ALLOWED_SITES = Object.freeze(SITE_TABLE.map((e) => e.site));

/** Lower case, no trailing dot, no leading "www.". */
export function normalizeHost(host) {
  return String(host).toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
}

function pathMatches(rule, pathname) {
  if (rule.exact !== undefined) return pathname === rule.exact;
  return pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`);
}

/**
 * The table entry that covers this host and this path, or undefined.
 * Exact hosts only (www. ignored): no sub-domain is trusted by default.
 */
export function entryFor(hostname, pathname) {
  const h = normalizeHost(hostname);
  return SITE_TABLE.find((e) => e.hosts.includes(h) && e.paths.some((r) => pathMatches(r, pathname)));
}

/** The entry that covers this host, whatever the path (for the permission check). */
export function entryForHost(hostname) {
  const h = normalizeHost(hostname);
  return SITE_TABLE.find((e) => e.hosts.includes(h));
}

/** Match pattern asked from the user for one site. */
export function permissionPattern(site) {
  return `https://*.${site}/*`;
}

export function allPermissionPatterns() {
  return ALLOWED_SITES.map(permissionPattern);
}

/**
 * Parses an address the extension may act on: https, no credentials, no port, and
 * host + path in SITE_TABLE.
 * @returns {{ok:true,url:string,host:string,site:string}|{ok:false,reason:string}}
 */
export function checkPageUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: 'bad_url' };
  }
  if (u.protocol !== 'https:') return { ok: false, reason: 'not_https' };
  if (u.username || u.password) return { ok: false, reason: 'credentials' };
  if (u.port) return { ok: false, reason: 'port' };
  const e = entryFor(u.hostname, u.pathname);
  if (!e) return { ok: false, reason: entryForHost(u.hostname) ? 'path_not_allowed' : 'host_not_allowed' };
  return { ok: true, url: u.href, host: u.hostname, site: e.site };
}

/** Same check, for an address the panel asks to open. */
export const checkOpenUrl = checkPageUrl;

/**
 * Is this ORIGIN (scheme://host:port) one the extension serves? `patterns` are the manifest's
 * content-script match patterns. Scheme and host are compared; a port in the pattern is
 * compared too (no port in the pattern = the scheme's default port only).
 */
export function matchesPanelOrigin(url, patterns) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  return patterns.some((p) => {
    const m = /^(https?):\/\/([^/:]+)(?::(\d{1,5}))?\/.*$/.exec(p);
    if (!m) return false;
    if (`${m[1]}:` !== u.protocol) return false;
    if (u.hostname !== m[2]) return false;
    // URL.port is '' for the scheme's default port.
    return u.port === (m[3] ?? '');
  });
}
