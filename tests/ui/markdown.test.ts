// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { countPlaceholders, renderMarkdown } from '../../src/ui/markdown';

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

describe('performance', () => {
  it('renders a 30 000-character single line in under 1 s', () => {
    const line = Array.from({ length: 3000 }, (_, i) => (i % 3 === 0 ? '**gras [À COMPLÉTER' : 'mot*_`[')).join(' ').slice(0, 30000);
    expect(line.length).toBe(30000);
    const t0 = performance.now();
    const out = renderMarkdown(line);
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(out.textContent?.length).toBeGreaterThan(0);
  });
});
