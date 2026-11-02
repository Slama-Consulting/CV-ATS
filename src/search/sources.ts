// Catalogue of job sites opened as pre-filled links in the user's own browser,
// plus the sites the user adds by hand (kept only in this browser's localStorage).
// Nothing here reads a site: the page just builds an address.
//
// Verification record for every site (terms, robots.txt, search-URL check):
// engine/SOURCES.md. A site whose search address could not be verified by really
// opening its results page ships WITHOUT `urlTemplate` and WITH `homeUrl`: the UI
// opens the home page and the user searches by hand.

export const CUSTOM_SOURCES_KEY = 'cvpanel.search.sources';
export const MAX_CUSTOM_SOURCES = 20;
const MAX_LABEL_CHARS = 60;
const MAX_URL_CHARS = 500;
const PLACEHOLDER = '{mots}';

export interface LinkSource {
  id: string;
  /** Proper name of the site (not an i18n key). */
  label: string;
  kind: 'link' | 'engine';
  /** https address containing {mots}. Absent when it could not be verified. */
  urlTemplate?: string;
  /** Home page to open when there is no urlTemplate. */
  homeUrl?: string;
  freelance: boolean;
}

function frozen(list: LinkSource[]): readonly LinkSource[] {
  return Object.freeze(list.map((s) => Object.freeze({ ...s })));
}

// kind is 'link' everywhere except Free-Work and Codeur.com. Free-Work: by decision of
// Walid (2026-11-01, personal use, the risk of the site's terms is his). Codeur.com
// (2026-11-02): its terms do not forbid robots and its public list needs no login; the
// engine reads only /projects?page=N (robots.txt) and filters the keywords locally, hence
// no urlTemplate. APEC (terms forbid robots), FreelanceRepublik (terms forbid robots),
// LeHibou (Cloudflare challenge), Comet (no public list), Upwork, LinkedIn and the rest
// stay links (engine/SOURCES.md).
export const DEFAULT_SOURCES: readonly LinkSource[] = frozen([
  { id: 'free-work', label: 'Free-Work', kind: 'engine', freelance: true, urlTemplate: 'https://www.free-work.com/fr/tech-it/jobs?query={mots}&contracts=contractor' },
  // APEC: motsCles redirects to q; see engine/SOURCES.md
  { id: 'apec', label: 'APEC', kind: 'link', freelance: false, urlTemplate: 'https://www.apec.fr/candidat/recherche-emploi.html/emploi?q={mots}' },
  { id: 'comet', label: 'Comet', kind: 'link', freelance: true, homeUrl: 'https://www.comet.co/' },
  { id: 'creme-de-la-creme', label: 'Crème de la Crème', kind: 'link', freelance: true, homeUrl: 'https://www.cremedelacreme.io/' },
  { id: 'freelancerepublik', label: 'FreelanceRepublik', kind: 'link', freelance: true, homeUrl: 'https://www.freelancerepublik.com/' },
  { id: 'lehibou', label: 'LeHibou', kind: 'link', freelance: true, homeUrl: 'https://www.lehibou.com/recherche/annonces' },
  { id: 'codeur', label: 'Codeur.com', kind: 'engine', freelance: true, homeUrl: 'https://www.codeur.com/projects' },
  { id: 'pylote', label: 'Pylote', kind: 'link', freelance: true, homeUrl: 'https://pylote.io/' },
  { id: 'upwork', label: 'Upwork', kind: 'link', freelance: true, urlTemplate: 'https://www.upwork.com/nx/search/jobs/?q={mots}' },
  { id: 'malt', label: 'Malt', kind: 'link', freelance: true, homeUrl: 'https://www.malt.fr/' },
  { id: 'fiverr', label: 'Fiverr', kind: 'link', freelance: true, homeUrl: 'https://www.fiverr.com/' },
  { id: 'freelancer', label: 'Freelancer.com', kind: 'link', freelance: true, homeUrl: 'https://www.fr.freelancer.com/jobs/' },
  { id: 'wttj', label: 'Welcome to the Jungle', kind: 'link', freelance: false, homeUrl: 'https://www.welcometothejungle.com/fr/jobs' },
  { id: 'indeed', label: 'Indeed', kind: 'link', freelance: false, urlTemplate: 'https://fr.indeed.com/jobs?q={mots}' },
  // LinkedIn: link only, never an engine (its terms forbid automated collection).
  { id: 'linkedin', label: 'LinkedIn', kind: 'link', freelance: false, urlTemplate: 'https://www.linkedin.com/jobs/search/?keywords={mots}' },
]);

/** The search address with the keywords encoded, or undefined without a template. */
export function buildSearchUrl(s: LinkSource, keywords: string[]): string | undefined {
  if (!s.urlTemplate) return undefined;
  // A lone surrogate makes encodeURIComponent throw: replace it with U+FFFD first.
  const joined = keywords
    .map((k) => k.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '�');
  let q: string;
  try {
    q = encodeURIComponent(joined);
  } catch {
    return undefined;
  }
  // split/join, not replace(): `$&` and friends in the keywords stay literal.
  return s.urlTemplate.split(PLACEHOLDER).join(q);
}

export type SourceRejection = 'label' | 'https' | 'placeholder' | 'host';

function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  if (!h.includes('.')) return true; // localhost, intranet names, IPv6 literals ([::1] has no dot)
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan') || h.endsWith('.home.arpa')) return true;
  // Any bare IP is refused, public or not: IPv6 literals and IPv4 (the URL parser
  // has already normalised 0x7f.1 or 2130706433 to dotted form).
  if (h.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true;
  return false;
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

function makeId(label: string, urlTemplate: string): string {
  const slug = label.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);
  return `custom-${slug || 'site'}-${hash(urlTemplate)}`;
}

/** Checks a hand-added site. Custom sites are always plain links. */
export function validateCustomSource(
  label: string,
  urlTemplate: string,
): { ok: true; source: LinkSource } | { ok: false; reason: SourceRejection } {
  const name = typeof label === 'string' ? label.trim().slice(0, MAX_LABEL_CHARS) : '';
  if (!name) return { ok: false, reason: 'label' };
  const tpl = typeof urlTemplate === 'string' ? urlTemplate.trim() : '';
  if (!tpl || tpl.length > MAX_URL_CHARS) return { ok: false, reason: 'https' };
  let u: URL;
  try {
    u = new URL(tpl.split(PLACEHOLDER).join('x'));
  } catch {
    return { ok: false, reason: 'https' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'host' };
  if (u.protocol !== 'https:') return { ok: false, reason: 'https' };
  if (!tpl.includes(PLACEHOLDER)) return { ok: false, reason: 'placeholder' };
  // The keywords must not decide where the address points.
  const authority = tpl.slice('https://'.length).split(/[/?#]/)[0] ?? '';
  if (authority.includes(PLACEHOLDER) || u.username || u.password || isPrivateHost(u.hostname)) return { ok: false, reason: 'host' };
  return { ok: true, source: { id: makeId(name, tpl), label: name, kind: 'link', urlTemplate: tpl, freelance: false } };
}

type Store = () => Storage | undefined;

export function loadCustomSources(storage: Store): LinkSource[] {
  try {
    const raw = storage()?.getItem(CUSTOM_SOURCES_KEY);
    if (!raw) return [];
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    const seen = new Set<string>();
    const out: LinkSource[] = [];
    for (const v of data) {
      if (!v || typeof v !== 'object') continue;
      const e = v as Partial<LinkSource>;
      // Re-validated: storage can be edited by hand. Always a plain link.
      const r = validateCustomSource(typeof e.label === 'string' ? e.label : '', typeof e.urlTemplate === 'string' ? e.urlTemplate : '');
      if (!r.ok || seen.has(r.source.id)) continue;
      seen.add(r.source.id);
      out.push(r.source);
      if (out.length >= MAX_CUSTOM_SOURCES) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function saveCustomSources(storage: Store, list: LinkSource[]): void {
  try {
    const s = storage();
    if (!s) return;
    const clean = list.slice(0, MAX_CUSTOM_SOURCES);
    if (clean.length === 0) s.removeItem(CUSTOM_SOURCES_KEY);
    else s.setItem(CUSTOM_SOURCES_KEY, JSON.stringify(clean));
  } catch {
    // Quota or blocked storage: the sites are simply not kept.
  }
}
