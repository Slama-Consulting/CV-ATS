// EN dictionary. Keys must stay identical to fr.ts (parity test).
export const en: Record<string, string> = {
  // --- App ---
  'app.title': 'CV Panel',
  'app.tagline':
    'A panel of language models reviews your CV against a job offer. These are opinions from language models, not a guarantee.',

  // --- Score ---
  'score.partial': 'Partial score',
  'score.partialOf': 'Partial score: {n} of {total}',

  // --- Local ATS checks ---
  'ats.contact_missing':
    'No readable email or phone number in the extracted text. Put them as plain text at the top of the document, not in a header, an image or an icon.',
  'ats.dates_unclear':
    'No recognised date. Write your periods like "2021 - 2023" or "January 2021 - March 2023" so the tool can rebuild your timeline.',
  'ats.section_name_unusual':
    'Unusual section title. Use standard headings such as "Experience", "Education" or "Skills": a tool that does not recognise a heading may skip the section.',
  'ats.layout_columns_suspected':
    'The extracted text alternates very short and very long lines, a possible sign of columns or tables read out of order. Prefer a single-column layout.',
  'ats.length_long':
    'The document is longer than 2 pages. Beyond that, the key points risk being skimmed or cut: tighten it to 1 or 2 pages.',
  'ats.length_short':
    'Fewer than 150 words extracted: the content may be too thin, or part of the text was not read (image, text box). Expand your duties and results.',

  // --- AI reviewers (names shown in "flagged by") ---
  'persona.recruiter': 'Rushed recruiter (30 seconds)',
  'persona.screen': 'Automated screen (first 10 seconds)',
  'persona.manager': 'Hiring manager',
  'persona.ceo': 'CEO',
  'persona.colleague': 'Teammate',
  'persona.rival': 'Rival applicant',

  // --- Pipeline (real progress lines) ---
  'pipeline.missingKeyword': 'missing keyword: {label}',
  'pipeline.atsQuoted': '{message} ("{line}")',

  // --- Rédacteur ---
  'writer.placeholder': 'TO COMPLETE: value to confirm',
};
