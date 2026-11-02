// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { MAX_DOC_CELLS, MAX_TABLE_CELLS, MAX_TABLE_COLS, countPlaceholders, renderMarkdown } from '../../src/ui/markdown';

const ALLOWED = new Set(['DIV', 'H1', 'H2', 'H3', 'H4', 'P', 'STRONG', 'EM', 'UL', 'OL', 'LI', 'BR', 'MARK', 'HR']);

function assertSafe(root: HTMLElement): void {
  for (const el of Array.from(root.querySelectorAll('*'))) {
    expect(ALLOWED.has(el.tagName), `unexpected <${el.tagName}>`).toBe(true);
    for (const a of Array.from(el.attributes)) {
      expect(a.name, `attribute ${a.name} on <${el.tagName}>`).toBe('class');
    }
  }
}

describe('renderMarkdown', () => {
  it('renders headings, paragraphs and line breaks', () => {
    const el = renderMarkdown('# Jane Doe\n## Experience\nLine one\nLine two\n\nNext paragraph');
    expect(el.querySelector('h1')?.textContent).toBe('Jane Doe');
    expect(el.querySelector('h2')?.textContent).toBe('Experience');
    const ps = el.querySelectorAll('p');
    expect(ps).toHaveLength(2);
    expect(ps[0].querySelector('br')).not.toBeNull();
    expect(ps[0].textContent).toBe('Line oneLine two');
    expect(ps[1].textContent).toBe('Next paragraph');
  });

  it('renders bullet and numbered lists', () => {
    const el = renderMarkdown('- one\n* two\n+ three\n\n1. first\n2) second');
    expect(el.querySelectorAll('ul > li')).toHaveLength(3);
    expect(el.querySelectorAll('ol > li')).toHaveLength(2);
    expect(el.querySelectorAll('ol > li')[1].textContent).toBe('second');
  });

  it('renders bold and italic', () => {
    const el = renderMarkdown('**bold** and *italic* and __b2__ and _i2_');
    expect(Array.from(el.querySelectorAll('strong')).map((n) => n.textContent)).toEqual(['bold', 'b2']);
    expect(Array.from(el.querySelectorAll('em')).map((n) => n.textContent)).toEqual(['italic', 'i2']);
  });

  it('keeps snake_case words intact', () => {
    const el = renderMarkdown('my_var_name stays');
    expect(el.querySelector('em')).toBeNull();
    expect(el.textContent).toBe('my_var_name stays');
  });

  it('renders links as plain text, never anchors', () => {
    const el = renderMarkdown('See [my site](https://example.com) now');
    expect(el.querySelector('a')).toBeNull();
    expect(el.textContent).toContain('my site');
    expect(el.textContent).toContain('https://example.com');
  });

  it('highlights placeholders', () => {
    const el = renderMarkdown('- Led [À COMPLÉTER : taille de l’équipe] people\n- [TO COMPLETE: year]');
    const marks = el.querySelectorAll('mark');
    expect(marks).toHaveLength(2);
    expect(marks[0].textContent).toBe('[À COMPLÉTER : taille de l’équipe]');
  });

  describe('hostile input produces text only', () => {
    const hostile = [
      '<img src=x onerror="alert(1)">',
      '<script>alert(1)</script>',
      '[x](javascript:alert(1))',
      '**<b>**',
      '# <iframe src="https://evil.example"></iframe>',
      '- <a href="https://evil.example" onclick="x()">click</a>',
      '*<svg onload=alert(1)>*',
    ];
    for (const src of hostile) {
      it(JSON.stringify(src), () => {
        const el = renderMarkdown(src);
        assertSafe(el);
        expect(el.querySelector('img, script, a, b, iframe, svg')).toBeNull();
      });
    }

    it('keeps the literal characters as text', () => {
      const el = renderMarkdown('<img src=x onerror="alert(1)"> **<b>**');
      expect(el.textContent).toContain('<img src=x onerror="alert(1)">');
      expect(el.querySelector('strong')?.textContent).toBe('<b>');
    });

    it('does not keep javascript: urls as anything clickable', () => {
      const el = renderMarkdown('[x](javascript:alert(1))');
      expect(el.querySelector('a')).toBeNull();
      expect(el.textContent).not.toContain('javascript:');
      expect(el.textContent).toContain('x');
    });
  });
});

describe('countPlaceholders', () => {
  it('counts FR and EN placeholders', () => {
    expect(countPlaceholders('a [À COMPLÉTER : x] b [TO COMPLETE: y] c [A COMPLETER: z]')).toBe(3);
  });
  it('returns 0 without placeholders', () => {
    expect(countPlaceholders('[link](https://x.y) and [brackets]')).toBe(0);
  });
});

/** Backstop only (K4): the assertions that matter are on structure; this catches a hang, not a slowdown. */
const BACKSTOP_MS = 10_000;
function timedRender(md: string): { el: HTMLElement; ms: number } {
  const t0 = performance.now();
  const el = renderMarkdown(md);
  return { el, ms: performance.now() - t0 };
}

describe('performance', () => {
  it('a 30 000-character single line of half-open markers: one paragraph, a fixed, linear structure', () => {
    const line = Array.from({ length: 3000 }, (_, i) => (i % 3 === 0 ? '**gras [À COMPLÉTER' : 'mot*_`[')).join(' ').slice(0, 30000);
    expect(line.length).toBe(30000);
    const { el, ms } = timedRender(line);
    expect(el.children).toHaveLength(1);
    // One bold span (the first "**" pairs with the last one), "*…*" italics between the
    // other markers, never a placeholder (none is closed) and never an anchor.
    expect(el.querySelectorAll('strong')).toHaveLength(1);
    expect(el.querySelectorAll('em')).toHaveLength(1664);
    expect(el.querySelectorAll('mark, a')).toHaveLength(0);
    expect(el.textContent).toHaveLength(26668);
    expect(ms).toBeLessThan(BACKSTOP_MS);
  });
});

describe('K3: links are bounded (text 1-500, address 0-2000 characters)', () => {
  it("'[a](x' repeated 20 000 times: no link, no element, the text is kept exactly", () => {
    const md = '[a](x'.repeat(20000);
    const { el, ms } = timedRender(md);
    expect(Array.from(el.children).map((c) => c.tagName)).toEqual(['P']);
    expect(el.querySelectorAll('*')).toHaveLength(1);
    expect(el.textContent).toBe(md);
    expect(ms).toBeLessThan(BACKSTOP_MS);
  });

  it("'[' repeated 50 000 times: one paragraph, the text is kept exactly", () => {
    const md = '['.repeat(50000);
    const { el, ms } = timedRender(md);
    expect(el.querySelectorAll('*')).toHaveLength(1);
    expect(el.textContent).toBe(md);
    expect(ms).toBeLessThan(BACKSTOP_MS);
  });

  it('link text of 500 characters is a link, 501 is literal text', () => {
    const at = (n: number) => renderMarkdown(`[${'a'.repeat(n)}](https://x.y)`).textContent;
    expect(at(500)).toBe(`${'a'.repeat(500)} (https://x.y)`);
    expect(at(501)).toBe(`[${'a'.repeat(501)}](https://x.y)`);
  });

  it('a link address of 2000 characters is read, 2001 is literal text', () => {
    const url = (n: number) => `https://x.y/${'u'.repeat(n - 'https://x.y/'.length)}`;
    expect(renderMarkdown(`[t](${url(2000)})`).textContent).toBe(`t (${url(2000)})`);
    expect(renderMarkdown(`[t](${url(2001)})`).textContent).toBe(`[t](${url(2001)})`);
  });
});

describe('pipe tables', () => {
  const TABLE_TAGS = new Set(['DIV', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'P', 'STRONG', 'EM', 'MARK', 'BR']);
  function assertSafeTable(root: HTMLElement): void {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      expect(TABLE_TAGS.has(el.tagName), `unexpected <${el.tagName}>`).toBe(true);
      for (const a of Array.from(el.attributes)) {
        expect(['class', 'scope'], `attribute ${a.name} on <${el.tagName}>`).toContain(a.name);
      }
    }
  }
  const rows = (el: HTMLElement) => Array.from(el.querySelectorAll('tbody tr')).map((tr) => Array.from(tr.children).map((c) => c.textContent));

  it('renders a header, an alignment row (skipped) and body rows', () => {
    const el = renderMarkdown('| Exigence | Niveau |\n| --- | :-: |\n| Kotlin | fort |\n| SQL | moyen |');
    const table = el.querySelector('div.md-table > table')!;
    expect(table).not.toBeNull();
    expect(Array.from(table.querySelectorAll('thead th')).map((th) => [th.textContent, th.getAttribute('scope')])).toEqual([
      ['Exigence', 'col'],
      ['Niveau', 'col'],
    ]);
    expect(rows(el)).toEqual([
      ['Kotlin', 'fort'],
      ['SQL', 'moyen'],
    ]);
    expect(el.textContent).not.toContain('---');
    assertSafeTable(el);
  });

  it('accepts rows without outer pipes, and keeps what surrounds the table', () => {
    const el = renderMarkdown('Avant\n\na | b\n--|--\n1 | 2\n\nAprès');
    expect(Array.from(el.children).map((c) => c.tagName)).toEqual(['P', 'DIV', 'P']);
    expect(rows(el)).toEqual([['1', '2']]);
  });

  it('formats cells inline (bold, italic, placeholder)', () => {
    const el = renderMarkdown('| a | b |\n|---|---|\n| **fort** | *moyen* [À COMPLÉTER : x] |');
    expect(el.querySelector('td strong')!.textContent).toBe('fort');
    expect(el.querySelector('td em')!.textContent).toBe('moyen');
    expect(el.querySelector('td mark.md-todo')).not.toBeNull();
  });

  it('keeps hostile cells inert: no element, no anchor, the text stays literal', () => {
    const el = renderMarkdown('| <img src=x onerror=alert(1)> | [x](javascript:alert(1)) |\n|---|---|\n| <script>alert(1)</script> | <b>y</b> |');
    expect(el.querySelector('img, script, a, b')).toBeNull();
    expect(Array.from(el.querySelectorAll('th')).map((c) => c.textContent)).toEqual(['<img src=x onerror=alert(1)>', 'x)']);
    expect(rows(el)).toEqual([['<script>alert(1)</script>', '<b>y</b>']]);
    assertSafeTable(el);
  });

  it('supports an escaped pipe inside a cell', () => {
    const el = renderMarkdown('| a | b |\n|---|---|\n| x \\| y | z |');
    expect(rows(el)).toEqual([['x | y', 'z']]);
  });

  it('keeps short rows as they are (no padding) and cuts long ones to the header width', () => {
    const el = renderMarkdown('| a | b | c |\n|---|---|---|\n| 1 |\n| 1 | 2 | 3 | 4 | 5 |');
    expect(rows(el)).toEqual([
      ['1'],
      ['1', '2', '3'],
    ]);
  });

  it('without an alignment row it is not a table, nor is a lone pipe or a mismatched rule', () => {
    for (const md of ['| a | b |\n| 1 | 2 |', '|', '| a | b |\n|---|', '| a |\nsuite']) {
      expect(renderMarkdown(md).querySelector('table'), md).toBeNull();
    }
    expect(renderMarkdown('| a | b |\n| 1 | 2 |').querySelector('p')!.textContent).toBe('| a | b || 1 | 2 |');
  });

  it('the table ends at the first line without a pipe or at a blank line', () => {
    const el = renderMarkdown('| a | b |\n|---|---|\n| 1 | 2 |\nsuite sans barre\n\n| c | d |\n|---|---|\n| 3 | 4 |');
    expect(el.querySelectorAll('table')).toHaveLength(2);
    expect(Array.from(el.children).map((c) => c.tagName)).toEqual(['DIV', 'P', 'DIV']);
    expect(el.children[1]!.textContent).toBe('suite sans barre');
  });

  it('a quoted line is left alone', () => {
    const el = renderMarkdown('> a | b\n> --- | ---\n> 1 | 2');
    expect(el.querySelector('table')).toBeNull();
    expect(el.textContent).toContain('> a | b');
  });

  it('a table inside a report still has its headings around it', () => {
    const el = renderMarkdown('## B. Correspondance\n\n| Exigence | Match |\n|---|---|\n| Kotlin | fort |\n\n## C. Niveau');
    expect(Array.from(el.children).map((c) => c.tagName)).toEqual(['H2', 'DIV', 'H2']);
  });
});

describe('pipe tables: caps against DOM amplification', () => {
  const count = (el: HTMLElement) => ({
    th: el.querySelectorAll('th').length,
    td: el.querySelectorAll('td').length,
    tr: el.querySelectorAll('tr').length,
    table: el.querySelectorAll('table').length,
  });
  const timed = timedRender;
  const cellsOf = (c: ReturnType<typeof count>) => c.th + c.td;

  it('exposes the caps', () => {
    expect([MAX_TABLE_COLS, MAX_TABLE_CELLS, MAX_DOC_CELLS]).toEqual([20, 2000, 5000]);
  });

  it('(a) 15 000 columns then 10 000 tiny rows (about 60 KB): not a table, no cell at all', () => {
    const cols = 15000;
    const header = '|' + 'a|'.repeat(cols);
    const rule = '|' + '-|'.repeat(cols);
    const md = [header, rule, ...Array.from({ length: 10000 }, () => '|x|')].join('\n');
    expect(md.length).toBeGreaterThan(60000);
    const { el, ms } = timed(md);
    expect(count(el)).toEqual({ th: 0, td: 0, tr: 0, table: 0 });
    expect(el.textContent).toContain('x|');
    expect(ms).toBeLessThan(BACKSTOP_MS);
  });

  it('a header one column too wide is a paragraph, 20 columns is a table', () => {
    const table = (n: number) => [`|${'h|'.repeat(n)}`, `|${'-|'.repeat(n)}`, `|${'c|'.repeat(n)}`].join('\n');
    expect(count(renderMarkdown(table(MAX_TABLE_COLS + 1)))).toEqual({ th: 0, td: 0, tr: 0, table: 0 });
    expect(count(renderMarkdown(table(MAX_TABLE_COLS)))).toEqual({ th: 20, td: 20, tr: 2, table: 1 });
  });

  it('(b) 30 000 one-column rows: the table stops at the cell cap, the rest is paragraphs', () => {
    const md = ['|h|', '|-|', ...Array.from({ length: 30000 }, () => '|x|')].join('\n');
    expect(md.length).toBeGreaterThan(60000 - 1);
    const { el, ms } = timed(md);
    const c = count(el);
    expect(c.th).toBe(1);
    expect(c.td).toBe(MAX_TABLE_CELLS - 1);
    expect(cellsOf(c)).toBeLessThanOrEqual(MAX_TABLE_CELLS);
    expect(c.tr).toBe(MAX_TABLE_CELLS); // the header row and the body rows
    expect(c.table).toBe(1);
    expect(el.querySelector('p')).not.toBeNull();
    expect(ms).toBeLessThan(BACKSTOP_MS);
  });

  it('(c) a 20-column header with 3 000 rows: at most 2 000 cells, rows are whole until the cap', () => {
    const row = '|' + 'x|'.repeat(20);
    const md = ['|' + 'h|'.repeat(20), '|' + '-|'.repeat(20), ...Array.from({ length: 3000 }, () => row)].join('\n');
    const { el, ms } = timed(md);
    const c = count(el);
    expect(cellsOf(c)).toBeLessThanOrEqual(MAX_TABLE_CELLS);
    expect(c.th).toBe(20);
    expect(c.td).toBe(1980); // 99 whole rows of 20 cells: the next row would pass 2 000
    expect(c.tr).toBe(100);
    expect(ms).toBeLessThan(BACKSTOP_MS);
  });

  it('(d) thousands of tiny one-row tables back to back: the document stops at 5 000 cells', () => {
    const one = '|h|\n|-|\n|x|\n';
    const md = Array.from({ length: 12000 }, () => one).join('\n');
    const { el, ms } = timed(md);
    const c = count(el);
    expect(cellsOf(c)).toBe(MAX_DOC_CELLS);
    expect(c.table).toBe(MAX_DOC_CELLS / 2);
    expect(c.tr).toBe(MAX_DOC_CELLS);
    expect(el.querySelector('p')).not.toBeNull(); // the tables after the cap are paragraphs
    expect(ms).toBeLessThan(BACKSTOP_MS);
  });

  it('the document cap also cuts a table in the middle: three big tables give exactly 5 000 cells', () => {
    const big = ['|h|', '|-|', ...Array.from({ length: 3000 }, () => '|x|')].join('\n');
    const { el, ms } = timed([big, big, big].join('\n\n'));
    const c = count(el);
    expect(c.table).toBe(3);
    expect(cellsOf(c)).toBe(MAX_DOC_CELLS);
    expect(c.th).toBe(3);
    expect(c.tr).toBe(MAX_DOC_CELLS);
    expect(el.querySelector('p')).not.toBeNull();
    expect(ms).toBeLessThan(BACKSTOP_MS);
  });

  it('wide rows below the caps stay linear: 100 000 characters of 20-column rows', () => {
    const row = '|' + 'ab|'.repeat(20);
    const md = ['|' + 'h|'.repeat(20), '|' + '-|'.repeat(20), ...Array.from({ length: 1500 }, () => row)].join('\n');
    const { el, ms } = timed(md);
    expect(count(el)).toEqual({ th: 20, td: 1980, tr: 100, table: 1 });
    expect(el.querySelectorAll('p')).toHaveLength(1); // the 1 401 rows past the cap, one paragraph
    expect(ms).toBeLessThan(BACKSTOP_MS);
  });

  it('a very long row is cut without being read to the end into cells', () => {
    const md = ['|a|b|', '|-|-|', '|1|2|' + '3|'.repeat(50000)].join('\n');
    const { el, ms } = timed(md);
    expect(Array.from(el.querySelectorAll('tbody td')).map((td) => td.textContent)).toEqual(['1', '2']);
    expect(el.querySelectorAll('p')).toHaveLength(0);
    expect(ms).toBeLessThan(BACKSTOP_MS);
  });
});
