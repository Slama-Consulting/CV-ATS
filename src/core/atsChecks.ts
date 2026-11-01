import type { ExtractedDoc, Lang } from '../types';

export interface AtsIssue {
  id: string;
  line?: string;
  severity: 1 | 2 | 3 | 4 | 5;
  messageKey: string;
}

const EMAIL = /[^\s@]+@[^\s@]+\.[A-Za-z]{2,}/;
const PHONE = /(?:\+|00)?\d[\d 	().-]{7,}\d/g;
const hasPhone = (t: string) =>
  (t.match(PHONE) ?? []).some((m) => m.replace(/\D/g, '').length >= 9);
const YEAR = /\b(?:19|20)\d{2}\b/;
const MONTH =
  /\b(?:janv(?:ier)?|f[ée]vr(?:ier)?|mars|avr(?:il)?|mai|juin|juil(?:let)?|ao[uû]t|sept(?:embre)?|oct(?:obre)?|nov(?:embre)?|d[ée]c(?:embre)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i;
const MONTH_YEAR = /\b(?:0?[1-9]|1[0-2])[/.-](?:19|20)?\d{2}\b/;

const strip = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const SECTIONS = {
  experience: [
    'experience', 'experiences', 'experience professionnelle', 'experiences professionnelles',
    'parcours professionnel', 'work experience', 'professional experience', 'employment',
    'employment history', 'work history', 'career',
  ],
  education: [
    'formation', 'formations', 'education', 'etudes', 'parcours academique', 'diplomes',
    'academic background', 'qualifications',
  ],
  skills: [
    'competences', 'competences cles', 'competences techniques', 'skills', 'key skills',
    'technical skills', 'core skills', 'expertise',
  ],
  other: [
    'profil', 'profil professionnel', 'resume', 'summary', 'professional summary', 'profile',
    'about', 'a propos', 'objectif', 'objective', 'langues', 'languages', "centres d'interet",
    'loisirs', 'interests', 'hobbies', 'projets', 'projects', 'certifications', 'certificats',
    'certificates', 'contact', 'coordonnees', 'references', 'benevolat', 'volunteering',
    'volunteer experience', 'publications', 'distinctions', 'awards', 'informatique', 'outils',
    'tools', 'stages', 'internships',
  ],
};

const normHeading = (line: string) =>
  strip(line)
    .replace(/[’]/g, "'")
    .replace(/[:\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

const ALL_KNOWN = new Set(Object.values(SECTIONS).flat());

function sectionOf(line: string): keyof typeof SECTIONS | null {
  const n = normHeading(line);
  for (const k of Object.keys(SECTIONS) as (keyof typeof SECTIONS)[]) {
    if (SECTIONS[k].includes(n)) return k;
  }
  return null;
}

const words = (s: string) => s.split(/\s+/).filter(Boolean);

function looksLikeHeading(line: string): boolean {
  const w = words(line);
  return (
    w.length >= 1 &&
    w.length <= 5 &&
    line.length <= 40 &&
    !/[\d@.,;|/]/.test(line) &&
    /^[A-ZÀ-Ý]/.test(line)
  );
}

type Kind = 's' | 'm' | 'l';
const kindOf = (l: string): Kind => {
  if (sectionOf(l)) return 'm'; // a real section heading is not a column fragment
  const n = words(l).length;
  return n <= 3 ? 's' : n >= 6 ? 'l' : 'm';
};

/** First short line of a run of >= 8 strictly alternating short/long lines. */
function findColumnRun(lines: string[]): string | undefined {
  let runStart = 0;
  for (let i = 0; i <= lines.length; i++) {
    const continues =
      i < lines.length &&
      kindOf(lines[i]) !== 'm' &&
      (i === runStart || kindOf(lines[i]) !== kindOf(lines[i - 1]));
    if (continues) continue;
    if (i - runStart >= 8) {
      return lines.slice(runStart, i).find((l) => kindOf(l) === 's');
    }
    runStart = i < lines.length && kindOf(lines[i]) === 'm' ? i + 1 : i;
  }
  return undefined;
}

export function runAtsChecks(
  doc: ExtractedDoc,
  _lang: Lang, // reserved: messages are resolved by key in the UI, so unused here
): { issues: AtsIssue[]; scoreOutOf30: number } {
  const issues: AtsIssue[] = [];
  const text = doc.text;
  const candidates: { line: string; afterBlank: boolean; index: number }[] = [];
  let blank = false;
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) {
      blank = true;
      continue;
    }
    candidates.push({ line: l, afterBlank: blank, index: candidates.length });
    blank = false;
  }
  const lines = candidates.map((c) => c.line);

  if (!EMAIL.test(text) && !hasPhone(text)) {
    issues.push({ id: 'contact_missing', severity: 4, messageKey: 'ats.contact_missing' });
  }

  if (!YEAR.test(text) && !MONTH_YEAR.test(text) && !MONTH.test(text)) {
    issues.push({ id: 'dates_unclear', severity: 3, messageKey: 'ats.dates_unclear' });
  }

  // Unusual section names: a candidate must look like a standalone heading (preceded by a
  // blank line, or fully upper-case), never sit in the first 3 non-empty lines (name / title /
  // contact block), and not be a known FR/EN section name.
  const odd = candidates.find(
    ({ line, afterBlank, index }) =>
      index >= 3 &&
      looksLikeHeading(line) &&
      !/[.!?]$/.test(line) &&
      (afterBlank || (line === line.toUpperCase() && line !== line.toLowerCase())) &&
      !ALL_KNOWN.has(normHeading(line)),
  );
  if (odd) {
    issues.push({
      id: 'section_name_unusual',
      line: odd.line,
      severity: 2,
      messageKey: 'ats.section_name_unusual',
    });
  }

  const run = findColumnRun(lines);
  if (run !== undefined) {
    issues.push({
      id: 'layout_columns_suspected',
      line: run,
      severity: 4,
      messageKey: 'ats.layout_columns_suspected',
    });
  }

  if (doc.pages > 2) {
    issues.push({ id: 'length', severity: 2, messageKey: 'ats.length_long' });
  } else if (words(text).length < 150) {
    issues.push({ id: 'length', severity: 2, messageKey: 'ats.length_short' });
  }

  const penalty = issues.reduce((s, i) => s + 2 * i.severity, 0);
  return { issues, scoreOutOf30: Math.max(0, 30 - penalty) };
}
