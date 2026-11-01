// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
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
});
