import { describe, expect, it } from 'vitest';
import { reorderSections, textToMarkdown } from '../../src/core/cvMarkdown';

const PLAIN = 'Jane Doe\njane@example.com\nExpérience\nDéveloppeuse Python chez Acme 2019 - 2023\n• Conçu une API\nFormation :\nMaster informatique 2019\nCompétences\nPython, SQL';

describe('textToMarkdown', () => {
  it('turns plain extracted text into headings and bullets, words unchanged', () => {
    const md = textToMarkdown(PLAIN);
    expect(md.startsWith('# Jane Doe')).toBe(true);
    expect(md).toContain('## Expérience');
    expect(md).toContain('## Formation');
    expect(md).toContain('## Compétences');
    expect(md).toContain('- Conçu une API');
    expect(md).toContain('Développeuse Python chez Acme 2019 - 2023');
  });

  it('leaves text that is already Markdown alone', () => {
    const md = '# Jane\n\n## Skills\n- Python';
    expect(textToMarkdown(md)).toBe(md);
  });
});

describe('reorderSections', () => {
  const md = '# Jane Doe\njane@example.com\n\n## Expérience\n- A\n\n## Hobbies perso\n- C\n\n## Formation\n- B\n\n## Compétences\n- D';

  it('orders the ## sections like the model, synonyms and languages included', () => {
    const out = reorderSections(md, ['Education', 'Skills', 'Work experience']);
    const pos = (s: string) => out.indexOf(s);
    expect(pos('# Jane Doe')).toBe(0);
    expect(pos('## Formation')).toBeLessThan(pos('## Compétences'));
    expect(pos('## Compétences')).toBeLessThan(pos('## Expérience'));
    // Unmatched sections keep their relative place after the matched ones.
    expect(pos('## Expérience')).toBeLessThan(pos('## Hobbies perso'));
  });

  it('keeps every line', () => {
    const out = reorderSections(md, ['Formation']);
    for (const line of md.split('\n').filter(Boolean)) expect(out).toContain(line);
  });

  it('returns the text unchanged when there is no section', () => {
    expect(reorderSections('Jane\nPython', ['Skills'])).toBe('Jane\nPython');
  });
});
