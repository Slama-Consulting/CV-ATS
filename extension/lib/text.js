// What is read from a tab, and what it is called afterwards.

/**
 * Injected into the tab by chrome.scripting.executeScript. Self-contained: it must not
 * use anything outside its body. Only reads; never touches the page.
 *
 * Besides the visible text it lists the page's own links (same host, https), because
 * innerText carries no address: without them an offer read here has no link to open.
 */
export function readPageText(max) {
  const body = document.body;
  const text = body && typeof body.innerText === 'string' ? body.innerText : '';
  const links = [];
  const seen = new Set();
  const host = location.hostname;
  for (const a of document.querySelectorAll('a[href]')) {
    if (links.length >= 300) break;
    let u;
    try {
      u = new URL(a.href);
    } catch {
      continue;
    }
    if (u.protocol !== 'https:' || u.hostname !== host || u.href.length > 500 || seen.has(u.href)) continue;
    const raw = a.innerText || a.getAttribute('aria-label') || a.getAttribute('title') || '';
    const label = String(raw).replace(/\s+/g, ' ').trim().slice(0, 300);
    if (label.length < 8) continue;
    seen.add(u.href);
    links.push({ href: u.href, label });
  }
  return { text: text.length > max ? text.slice(0, max) : text, truncated: text.length > max, readyState: document.readyState, links };
}

/** Starts the links trailer appended to a read page. Same value as LINKS_MARK in src/search/parsePaste.ts. */
export const LINKS_MARK = '=====CVPANEL-LIENS=====';
export const MAX_LINKS_CHARS = 15000;

/**
 * The trailer listing the page's links, one "address<TAB>label" per line, or '' without any.
 * What the tab returned is untrusted: every entry is checked again (https, the tab's own host).
 */
export function linksBlock(links, pageUrl) {
  let host;
  try {
    host = new URL(pageUrl).hostname;
  } catch {
    return '';
  }
  if (!Array.isArray(links)) return '';
  let out = '';
  for (const l of links) {
    if (!l || typeof l.href !== 'string' || typeof l.label !== 'string' || l.href.length > 500) continue;
    let u;
    try {
      u = new URL(l.href);
    } catch {
      continue;
    }
    if (u.protocol !== 'https:' || u.hostname !== host || /\s/.test(u.href)) continue;
    const label = l.label.replace(/\s+/g, ' ').trim().slice(0, 300);
    if (label.length < 8) continue;
    const line = `${u.href}\t${label}\n`;
    if (out.length + line.length > MAX_LINKS_CHARS) break;
    out += line;
  }
  return out ? `\n\n${LINKS_MARK}\n${out}` : '';
}

const LOGIN_PATH = /\/(login|log-in|signin|sign-in|sign_in|signup|sign-up|authwall|checkpoint|session\/new|connexion|identification|auth|uas\/login|account\/login|captcha)(\/|$)/i;
const WALL_WORDS =
  /se connecter|connectez-vous|identifiez-vous|sign in|log in|login required|créer un compte|create an account|verify you are human|vérifiez que vous êtes humain|captcha|just a moment|checking your browser|vérification de votre navigateur|access denied|accès refusé|unusual traffic|are you a robot|êtes-vous un robot/i;

export const MIN_USEFUL_CHARS = 80;
/** A page shorter than this that carries login or check wording is taken for a wall. */
export const WALL_MAX_CHARS = 1500;

/**
 * 'read' | 'empty' | 'login_wall'. login_wall is a suspicion, not a proof: the panel says so
 * and the text stays available by hand (copy and paste).
 */
export function classifyPage({ url, text }) {
  let path = '';
  try {
    path = new URL(url).pathname;
  } catch {
    // no usable address: only the text decides
  }
  const t = typeof text === 'string' ? text.trim() : '';
  if (LOGIN_PATH.test(path)) return 'login_wall';
  if (t.length < WALL_MAX_CHARS && WALL_WORDS.test(t)) return 'login_wall';
  if (t.length < MIN_USEFUL_CHARS) return 'empty';
  return 'read';
}

export function capText(text, max) {
  const s = typeof text === 'string' ? text : '';
  return s.length > max ? { text: s.slice(0, max), truncated: true } : { text: s, truncated: false };
}
