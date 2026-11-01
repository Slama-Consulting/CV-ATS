// A tiny, tolerant HTML reader for the pure parsers. It never evaluates anything:
// text comes out as plain strings (entities decoded once), tags never become output.
// Written here so the engine needs no dependency other than Playwright.

export interface El {
  tag: string;
  attrs: Record<string, string>;
  children: Array<El | string>;
  parent: El | null;
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style']);
const MAX_DEPTH = 200;

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  euro: '€',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  laquo: '«',
  raquo: '»',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '';
      return code === 0xa0 ? ' ' : String.fromCodePoint(code);
    }
    return NAMED[body.toLowerCase()] ?? m;
  });
}

function parseAttrs(src: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const name = m[1]!.toLowerCase();
    if (!(name in attrs)) attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/** Parses an HTML string into a light tree. Unknown or broken markup never throws. */
export function parseHtml(html: string): El {
  const root: El = { tag: '#root', attrs: {}, children: [], parent: null };
  let cur = root;
  let depth = 0;
  let i = 0;
  const n = html.length;
  const pushText = (t: string): void => {
    if (t) cur.children.push(decodeEntities(t));
  };
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      pushText(html.slice(i));
      break;
    }
    if (lt > i) pushText(html.slice(i, lt));
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    const next = html[lt + 1] ?? '';
    if (next === '!' || next === '?') {
      const end = html.indexOf('>', lt);
      i = end === -1 ? n : end + 1;
      continue;
    }
    if (next === '/') {
      const end = html.indexOf('>', lt);
      const name = html.slice(lt + 2, end === -1 ? n : end).trim().toLowerCase();
      i = end === -1 ? n : end + 1;
      // Close the nearest matching open element; an unmatched end tag is ignored.
      let p: El | null = cur;
      while (p && p.tag !== name) p = p.parent;
      if (p && p.parent) {
        const levels = (() => {
          let c = 0;
          let q: El | null = cur;
          while (q && q !== p) {
            c++;
            q = q.parent;
          }
          return c + 1;
        })();
        cur = p.parent;
        depth = Math.max(0, depth - levels);
      }
      continue;
    }
    if (!/[a-zA-Z]/.test(next)) {
      pushText('<');
      i = lt + 1;
      continue;
    }
    // Start tag: find the closing '>' outside quotes.
    let j = lt + 1;
    let quote = '';
    while (j < n) {
      const c = html[j]!;
      if (quote) {
        if (c === quote) quote = '';
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
      j++;
    }
    const inner = html.slice(lt + 1, j);
    i = j < n ? j + 1 : n;
    const m = /^([a-zA-Z][a-zA-Z0-9:-]*)([\s\S]*)$/.exec(inner)!;
    const tag = m[1]!.toLowerCase();
    const selfClosing = /\/\s*$/.test(m[2]!);
    const el: El = { tag, attrs: parseAttrs(m[2]!.replace(/\/\s*$/, '')), children: [], parent: cur };
    cur.children.push(el);
    if (VOID.has(tag) || selfClosing) continue;
    if (RAW_TEXT.has(tag)) {
      const close = new RegExp(`</${tag}\\s*>`, 'i').exec(html.slice(i));
      const end = close ? i + close.index : n;
      el.children.push(html.slice(i, end));
      i = close ? end + close[0].length : n;
      continue;
    }
    if (depth >= MAX_DEPTH) continue; // absurdly deep: keep as a leaf, do not nest further
    cur = el;
    depth++;
  }
  return root;
}

export function hasClass(el: El, cls: string): boolean {
  const c = el.attrs.class;
  return c !== undefined && c.split(/\s+/).includes(cls);
}

export function walk(el: El, visit: (e: El) => void): void {
  for (const c of el.children) {
    if (typeof c !== 'string') {
      visit(c);
      walk(c, visit);
    }
  }
}

export function findAll(el: El, pred: (e: El) => boolean): El[] {
  const out: El[] = [];
  walk(el, (e) => {
    if (pred(e)) out.push(e);
  });
  return out;
}

export function findFirst(el: El, pred: (e: El) => boolean): El | undefined {
  for (const c of el.children) {
    if (typeof c === 'string') continue;
    if (pred(c)) return c;
    const d = findFirst(c, pred);
    if (d) return d;
  }
  return undefined;
}

export function closest(el: El, pred: (e: El) => boolean): El | undefined {
  for (let p: El | null = el.parent; p; p = p.parent) if (pred(p)) return p;
  return undefined;
}

const BLOCK = new Set(['p', 'div', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br', 'tr', 'section', 'article', 'header', 'footer']);

/** Plain text of an element. `blocks`: block elements and <br> become line breaks. Scripts/styles are skipped. */
export function textOf(el: El, blocks = false): string {
  let out = '';
  const rec = (e: El): void => {
    for (const c of e.children) {
      if (typeof c === 'string') {
        if (e.tag !== 'script' && e.tag !== 'style') out += c;
      } else {
        if (c.tag === 'script' || c.tag === 'style') continue;
        const isBlock = blocks && BLOCK.has(c.tag);
        if (isBlock) out += '\n';
        rec(c);
        if (isBlock) out += '\n';
      }
    }
  };
  rec(el);
  return out;
}

/** Collapses every run of whitespace (nbsp already decoded to a plain space) to one space. */
export function squash(s: string): string {
  return s.replace(/[\s ]+/g, ' ').trim();
}

/** Keeps paragraph breaks, collapses the rest. */
export function squashLines(s: string): string {
  return s
    .split('\n')
    .map((l) => l.replace(/[ \t ]+/g, ' ').trim())
    .filter((l) => l !== '')
    .join('\n');
}
