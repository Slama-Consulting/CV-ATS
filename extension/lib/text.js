// What is read from a tab, and what it is called afterwards.

/**
 * Injected into the tab by chrome.scripting.executeScript. Self-contained: it must not
 * use anything outside its body. Only reads; never touches the page.
 */
export function readPageText(max) {
  const body = document.body;
  const text = body && typeof body.innerText === 'string' ? body.innerText : '';
  return { text: text.length > max ? text.slice(0, max) : text, truncated: text.length > max, readyState: document.readyState };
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
