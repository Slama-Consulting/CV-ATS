// Safe Markdown renderer for untrusted CV / model text.
// Every node is built with createElement / createTextNode: no HTML parsing ever
// happens, so `<script>`, `<img onerror>` or any tag stays literal text.
// Supported: # headings (1-4), paragraphs with line breaks, - * + bullets,
// 1. / 1) numbered lists, **bold** / __bold__, *italic* / _italic_, --- rules,
// [À COMPLÉTER : …] / [TO COMPLETE: …] placeholders (highlighted), pipe tables
// (header row, alignment row, body rows; cells go through the same inline renderer) and links
// rendered as plain text (never anchors).

const PLACEHOLDER = String.raw`\[(?:À|A) COMPL[ÉE]TER\s*:[^\]\n]*\]|\[TO COMPLETE\s*:[^\]\n]*\]`;

export function countPlaceholders(md: string): number {
  return (md.match(new RegExp(PLACEHOLDER, 'giu')) ?? []).length;
}

/** A longer link text or address is not a link: it stays literal text. */
export const MAX_LINK_TEXT = 500;
export const MAX_LINK_URL = 2000;

const INLINE = new RegExp(
  [
    `(?<ph>${PLACEHOLDER})`,
    // Both groups bounded (K3): an unbounded text group rescans the rest of the line from
    // every "[", which is quadratic on "[[[[…".
    String.raw`\[(?<lt>[^\]\n]{1,${MAX_LINK_TEXT}})\]\((?<lu>[^)\s]{0,${MAX_LINK_URL}})\)`,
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

// Caps against DOM amplification (the text is untrusted: model output, pasted text, CV):
// a table has at most MAX_TABLE_COLS columns (a wider header/alignment pair is not a table, the
// lines stay paragraphs), at most MAX_TABLE_CELLS cells in all (further rows end the table and
// stay paragraphs), and a whole document at most MAX_DOC_CELLS table cells (further tables stay
// paragraphs). Short rows are NOT padded: each created cell comes from the input, so the work
// and the DOM stay linear in the size of the text.
export const MAX_TABLE_COLS = 20;
export const MAX_TABLE_CELLS = 2000;
export const MAX_DOC_CELLS = 5000;

/**
 * The cells of a pipe-table row, or null when the line has no pipe. A leading and a trailing
 * pipe are optional; `\|` is a literal pipe inside a cell. Reading stops after `max` + 1 cells:
 * a longer row comes back with max + 1 entries (the caller cuts it or refuses it).
 */
function tableCells(line: string, max: number = MAX_TABLE_COLS): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || trimmed.startsWith('>')) return null;
  let body = trimmed.startsWith('|') ? trimmed.slice(1) : trimmed;
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < body.length && cells.length <= max; i++) {
    const c = body[i];
    if (c === '\\' && body[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (c === '|') {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  if (cells.length <= max) cells.push(cur.trim());
  return cells;
}

const ALIGN_CELL = /^:?-+:?$/;

/** A table starts with a header row followed by an alignment row (`| --- | :-: |`) of the same width. */
function isTableStart(header: string, align: string | undefined): boolean {
  if (align === undefined) return false;
  const head = tableCells(header);
  const rule = tableCells(align);
  return (
    !!head &&
    !!rule &&
    head.length <= MAX_TABLE_COLS &&
    head.some((c) => c !== '') &&
    rule.length === head.length &&
    rule.every((c) => ALIGN_CELL.test(c))
  );
}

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

  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let docCells = 0;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) {
      close();
      continue;
    }
    let m: RegExpExecArray | null;
    if (docCells + (tableCells(line)?.length ?? 0) <= MAX_DOC_CELLS && isTableStart(line, lines[i + 1])) {
      close();
      const head = tableCells(line)!;
      const width = head.length;
      let tableCount = width;
      docCells += width;
      const table = doc.createElement('table');
      const thead = doc.createElement('thead');
      const hr = doc.createElement('tr');
      for (const c of head) {
        const th = doc.createElement('th');
        th.setAttribute('scope', 'col');
        th.append(...inline(doc, c));
        hr.appendChild(th);
      }
      thead.appendChild(hr);
      const tbody = doc.createElement('tbody');
      i += 2; // the header and the alignment row
      for (; i < lines.length; i++) {
        const cells = lines[i].trim() ? tableCells(lines[i], width) : null;
        if (!cells) break;
        // Ragged rows: only the cells present, cut to the header width.
        const n = Math.min(cells.length, width);
        if (tableCount + n > MAX_TABLE_CELLS || docCells + n > MAX_DOC_CELLS) break; // the rest stays paragraphs
        tableCount += n;
        docCells += n;
        const tr = doc.createElement('tr');
        for (let k = 0; k < n; k++) {
          const td = doc.createElement('td');
          td.append(...inline(doc, cells[k]));
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      i--; // the line that ended the table is read again by the loop
      table.append(thead, tbody);
      const wrap = doc.createElement('div');
      wrap.className = 'md-table';
      wrap.appendChild(table);
      root.appendChild(wrap);
    } else if ((m = HEADING.exec(line))) {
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
