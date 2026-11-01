// Safe Markdown renderer for untrusted CV / model text.
// Every node is built with createElement / createTextNode: no HTML parsing ever
// happens, so `<script>`, `<img onerror>` or any tag stays literal text.
// Supported: # headings (1-4), paragraphs with line breaks, - * + bullets,
// 1. / 1) numbered lists, **bold** / __bold__, *italic* / _italic_, --- rules,
// [À COMPLÉTER : …] / [TO COMPLETE: …] placeholders (highlighted), and links
// rendered as plain text (never anchors).

const PLACEHOLDER = String.raw`\[(?:À|A) COMPL[ÉE]TER\s*:[^\]\n]*\]|\[TO COMPLETE\s*:[^\]\n]*\]`;

export function countPlaceholders(md: string): number {
  return (md.match(new RegExp(PLACEHOLDER, 'giu')) ?? []).length;
}

const INLINE = new RegExp(
  [
    `(?<ph>${PLACEHOLDER})`,
    String.raw`\[(?<lt>[^\]\n]+)\]\((?<lu>[^)\s]*)\)`,
    String.raw`\*\*(?<b1>.+?)\*\*`,
    String.raw`(?<![\p{L}\p{N}_])__(?<b2>.+?)__(?![\p{L}\p{N}_])`,
    String.raw`\*(?<i1>[^*\s](?:[^*]*?[^*\s])?)\*`,
    String.raw`(?<![\p{L}\p{N}_])_(?<i2>[^_\s](?:[^_]*?[^_\s])?)_(?![\p{L}\p{N}_])`,
  ].join('|'),
  'giu',
);

const SAFE_URL = /^(https?:\/\/|mailto:|www\.)/i;

function inline(doc: Document, text: string, depth = 0): Node[] {
  const out: Node[] = [];
  const re = new RegExp(INLINE.source, INLINE.flags);
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(doc.createTextNode(text.slice(last, m.index)));
    last = m.index + m[0].length;
    const g = m.groups ?? {};
    if (g.ph !== undefined) {
      const mark = doc.createElement('mark');
      mark.className = 'md-todo';
      mark.textContent = g.ph;
      out.push(mark);
    } else if (g.lt !== undefined) {
      // Links are untrusted: plain text only; the URL is shown only when harmless.
      const url = g.lu ?? '';
      out.push(doc.createTextNode(SAFE_URL.test(url) ? `${g.lt} (${url})` : g.lt));
    } else {
      const bold = g.b1 ?? g.b2;
      const el = doc.createElement(bold !== undefined ? 'strong' : 'em');
      const inner = bold ?? g.i1 ?? g.i2 ?? '';
      if (depth < 3) el.append(...inline(doc, inner, depth + 1));
      else el.textContent = inner;
      out.push(el);
    }
  }
  if (last < text.length) out.push(doc.createTextNode(text.slice(last)));
  return out;
}

const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d{1,3}[.)]\s+(.*)$/;

export function renderMarkdown(md: string, doc: Document = document): HTMLElement {
  const root = doc.createElement('div');
  root.className = 'md';
  // Open blocks (held in an object so closures and the loop share them).
  const open: {
    para: HTMLParagraphElement | null;
    list: HTMLUListElement | HTMLOListElement | null;
    item: HTMLLIElement | null;
  } = { para: null, list: null, item: null };

  const close = () => {
    open.para = null;
    open.list = null;
    open.item = null;
  };

  const addItem = (kind: 'ul' | 'ol', text: string) => {
    open.para = null;
    if (!open.list || open.list.tagName.toLowerCase() !== kind) {
      open.list = doc.createElement(kind);
      root.appendChild(open.list);
    }
    const li = doc.createElement('li');
    li.append(...inline(doc, text));
    open.list.appendChild(li);
    open.item = li;
  };

  for (const raw of md.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) {
      close();
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = HEADING.exec(line))) {
      close();
      const level = Math.min(m[1].length, 4);
      const hd = doc.createElement(`h${level}`);
      hd.append(...inline(doc, m[2]));
      root.appendChild(hd);
    } else if (RULE.test(line)) {
      close();
      root.appendChild(doc.createElement('hr'));
    } else if ((m = BULLET.exec(line))) {
      addItem('ul', m[1]);
    } else if ((m = NUMBERED.exec(line))) {
      addItem('ol', m[1]);
    } else if (open.item && /^\s+/.test(raw)) {
      // Indented continuation of a list item.
      open.item.append(doc.createElement('br'), ...inline(doc, line.trim()));
    } else {
      open.list = null;
      open.item = null;
      if (open.para) {
        open.para.append(doc.createElement('br'), ...inline(doc, line.trim()));
      } else {
        const p = doc.createElement('p');
        p.append(...inline(doc, line.trim()));
        root.appendChild(p);
        open.para = p;
      }
    }
  }
  return root;
}

/**
 * Screen previews only (never the PDF export): the CV's own headings sit below the
 * page's h1 in the outline, so an assistive-tech heading list stays one h1 deep.
 * Visual styling is unchanged (it keys on the tag, not the level).
 */
export function nestUnderPageHeading(root: Element): Element {
  for (const hd of Array.from(root.querySelectorAll('h1, h2, h3, h4'))) {
    hd.setAttribute('aria-level', String(Number(hd.tagName.slice(1)) + 1));
  }
  return root;
}
