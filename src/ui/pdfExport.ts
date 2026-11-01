// PDF export through the browser's print dialog ("Save as PDF").
// The given HTML (the serialized output of the safe Markdown renderer) is parsed
// in an inert DOMParser document, then copied node by node through an allow-list:
// only structural tags and the `class` attribute survive, everything else is
// unwrapped or dropped. The copy goes into a print-only container; the
// `@media print` rules in styles.css hide the app and show only that container.
// Optional model-CV style variables are re-checked against a fixed key allow-list
// and value patterns (src/ui/modelStyle.ts) and set through the CSSOM: no CSS
// text from outside ever reaches the page.
import { sanitizeStyleVars, setStyleVars } from './modelStyle';

export const PRINT_ROOT_ID = 'print-root';

const KEEP = new Set(['div', 'h1', 'h2', 'h3', 'h4', 'p', 'strong', 'em', 'ul', 'ol', 'li', 'br', 'mark', 'hr']);
const DROP = new Set(['script', 'style', 'template', 'iframe', 'object', 'embed', 'noscript', 'svg', 'math', 'img', 'video', 'audio', 'link', 'meta']);
const CLASSES = new Set(['md', 'md-todo']);

function copySafe(src: Node, doc: Document): Node | null {
  if (src.nodeType === 3) return doc.createTextNode(src.textContent ?? '');
  if (src.nodeType !== 1) return null;
  const el = src as Element;
  const tag = el.tagName.toLowerCase();
  if (DROP.has(tag)) return null;
  const kids = Array.from(el.childNodes)
    .map((c) => copySafe(c, doc))
    .filter((n): n is Node => n !== null);
  if (!KEEP.has(tag)) {
    const frag = doc.createDocumentFragment();
    frag.append(...kids);
    return frag;
  }
  const out = doc.createElement(tag);
  const cls = (el.getAttribute('class') ?? '').split(/\s+/).filter((c) => CLASSES.has(c));
  if (cls.length) out.className = cls.join(' ');
  out.append(...kids);
  return out;
}

export function exportPdf(html: string, styleVars?: Record<string, string>): void {
  const doc = document;
  doc.getElementById(PRINT_ROOT_ID)?.remove();
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const root = doc.createElement('div');
  root.id = PRINT_ROOT_ID;
  root.className = 'print-sheet';
  const vars = sanitizeStyleVars(styleVars);
  if (Object.keys(vars).length) setStyleVars(root, vars);
  for (const n of Array.from(parsed.body.childNodes)) {
    const safe = copySafe(n, doc);
    if (safe) root.appendChild(safe);
  }
  doc.body.appendChild(root);
  doc.body.classList.add('is-printing');

  const cleanup = () => {
    window.removeEventListener('afterprint', cleanup);
    root.remove();
    doc.body.classList.remove('is-printing');
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}
