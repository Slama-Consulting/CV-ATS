// Local, AI-free helpers for the model-CV feature without a key: give plain
// extracted CV text a Markdown structure, and order its sections like a model.
// Words are never changed: lines are only marked up or moved as whole sections.
import { norm } from './normalize';

// Canonical section groups, matched on normalized (accent-free, lowercase) titles.
const GROUPS: Record<string, string[]> = {
  summary: ['profil', 'profile', 'resume', 'summary', 'a propos', 'about me', 'about', 'objectif', 'objective', 'presentation', 'synthese'],
  experience: [
    'experience', 'experiences', 'experience professionnelle', 'experiences professionnelles', 'parcours',
    'parcours professionnel', 'work experience', 'professional experience', 'employment', 'emplois', 'career',
  ],
  education: ['formation', 'formations', 'education', 'etudes', 'diplomes', 'academic background', 'qualifications', 'cursus'],
  skills: ['competences', 'competences techniques', 'skills', 'technical skills', 'savoir-faire', 'expertise', 'outils', 'tools'],
  languages: ['langues', 'languages'],
  projects: ['projets', 'projects', 'realisations', 'achievements', 'portfolio'],
  certifications: ['certifications', 'certificats', 'certificates', 'licenses'],
  interests: ["centres d'interet", 'interets', 'interests', 'loisirs', 'hobbies', 'activites'],
  contact: ['contact', 'coordonnees', 'contact details'],
  volunteering: ['benevolat', 'volunteering', 'engagement associatif', 'volunteer experience'],
  references: ['references'],
};

const MAX_TITLE_CHARS = 40;

export function sectionGroup(title: string): string | undefined {
  const n = norm(title).replace(/[:.]+$/, '').trim();
  if (!n || n.length > MAX_TITLE_CHARS) return undefined;
  for (const [group, names] of Object.entries(GROUPS)) {
    if (names.includes(n)) return group;
  }
  return undefined;
}

const HAS_MD_HEADING = /^\s{0,3}#{1,6}\s/m;
const BULLET = /^\s*[•·▪◦‣–—*-]\s*(.+)$/;

/** Plain text → Markdown: first line as the name, known section titles as ##, bullets as -. */
export function textToMarkdown(text: string): string {
  const trimmed = text.replace(/\r\n?/g, '\n').trim();
  if (!trimmed || HAS_MD_HEADING.test(trimmed)) return trimmed;
  const out: string[] = [];
  let named = false;
  for (const raw of trimmed.split('\n')) {
    const line = raw.trim();
    if (!line) {
      out.push('');
      continue;
    }
    if (!named) {
      out.push(`# ${line}`, '');
      named = true;
      continue;
    }
    if (sectionGroup(line)) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      out.push(`## ${line.replace(/\s*:\s*$/, '')}`, '');
      continue;
    }
    const b = BULLET.exec(line);
    out.push(b ? `- ${b[1]}` : line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const H2 = /^\s{0,3}##\s+(.*?)\s*#*\s*$/;

/** Moves whole `##` sections into the model's order; unmatched sections keep their relative order after. */
export function reorderSections(md: string, order: string[]): string {
  const lines = md.split('\n');
  const preamble: string[] = [];
  const sections: { title: string; lines: string[] }[] = [];
  for (const line of lines) {
    const m = H2.exec(line);
    if (m) sections.push({ title: m[1], lines: [line] });
    else if (sections.length) sections[sections.length - 1].lines.push(line);
    else preamble.push(line);
  }
  if (!sections.length) return md;
  const wanted = order.map((o) => ({ group: sectionGroup(o), name: norm(o) }));
  const rank = (title: string): number => {
    const g = sectionGroup(title);
    const n = norm(title);
    const i = wanted.findIndex((w) => (g !== undefined && w.group === g) || w.name === n);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const sorted = sections
    .map((s, i) => ({ s, i, r: rank(s.title) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ s }) => {
      const body = [...s.lines];
      while (body.length > 1 && body[body.length - 1].trim() === '') body.pop();
      return body.join('\n');
    });
  const head = preamble.join('\n').trimEnd();
  return [head, ...sorted].filter((p) => p !== '').join('\n\n');
}
