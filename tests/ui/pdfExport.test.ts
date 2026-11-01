// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FONT_STACKS } from '../../src/ui/modelStyle';
import { exportPdf, PRINT_ROOT_ID } from '../../src/ui/pdfExport';

afterEach(() => {
  document.body.replaceChildren();
  document.body.className = '';
  vi.restoreAllMocks();
});

describe('exportPdf', () => {
  it('builds a print-only view and opens the print dialog', () => {
    let seen = '';
    const print = vi.spyOn(window, 'print').mockImplementation(() => {
      seen = document.getElementById(PRINT_ROOT_ID)?.textContent ?? '';
    });
    exportPdf('<div class="md"><h1>Jane</h1><ul><li>one</li></ul></div>');
    expect(print).toHaveBeenCalledTimes(1);
    expect(seen).toContain('Jane');
    expect(seen).toContain('one');
  });

  it('never carries scripts, images, links or attributes into the print view', () => {
    let found: Element | null = null;
    let attrs = 0;
    vi.spyOn(window, 'print').mockImplementation(() => {
      const root = document.getElementById(PRINT_ROOT_ID)!;
      found = root.querySelector('script, img, a, iframe, style');
      for (const el of Array.from(root.querySelectorAll('*'))) {
        for (const a of Array.from(el.attributes)) if (a.name !== 'class') attrs++;
      }
    });
    exportPdf(
      '<p onclick="x()">hi<img src=x onerror="alert(1)"><script>alert(1)</script><a href="javascript:x">l</a></p>',
    );
    expect(found).toBeNull();
    expect(attrs).toBe(0);
  });

  it('removes the print view after printing', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {});
    exportPdf('<p>x</p>');
    window.dispatchEvent(new Event('afterprint'));
    expect(document.getElementById(PRINT_ROOT_ID)).toBeNull();
  });

  it('does not use window.open or document.write', () => {
    vi.spyOn(window, 'print').mockImplementation(() => {});
    const open = vi.spyOn(window, 'open');
    const write = vi.spyOn(document, 'write');
    exportPdf('<p>x</p>');
    expect(open).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('carries sanitized model style variables onto the print view', () => {
    let style = '';
    let columns: string | undefined;
    let cls = '';
    vi.spyOn(window, 'print').mockImplementation(() => {
      const root = document.getElementById(PRINT_ROOT_ID)!;
      style = root.getAttribute('style') ?? '';
      columns = root.dataset.columns;
      cls = root.className;
    });
    exportPdf('<p>x</p>', { '--cv-accent': '#123456', '--cv-heading-font': FONT_STACKS.serif, '--cv-columns': '2' });
    expect(style).toContain('--cv-accent: #123456');
    expect(style).toContain('--cv-heading-font');
    expect(columns).toBe('2');
    expect(cls).toContain('cv-model');
  });

  it('drops hostile style keys and values', () => {
    let style = '';
    let columns: string | undefined;
    vi.spyOn(window, 'print').mockImplementation(() => {
      const root = document.getElementById(PRINT_ROOT_ID)!;
      style = root.getAttribute('style') ?? '';
      columns = root.dataset.columns;
    });
    exportPdf('<p>x</p>', {
      '--cv-accent': '#123456',
      background: 'url(https://evil.example/x.png)',
      '--cv-heading-font': "x; } body { display: none } .a { font-family: 'y",
      '--cv-rule': 'red;background:url(x)',
      '--cv-columns': '3',
      '--other': '#123456',
    });
    expect(style).toBe('--cv-accent: #123456;');
    expect(columns).toBeUndefined();
  });

  it('keeps the plain print view when no style is given', () => {
    let root: HTMLElement | null = null;
    vi.spyOn(window, 'print').mockImplementation(() => {
      root = document.getElementById(PRINT_ROOT_ID);
    });
    exportPdf('<p>x</p>');
    expect(root!.hasAttribute('style')).toBe(false);
    expect(root!.className).toBe('print-sheet');
  });
});
