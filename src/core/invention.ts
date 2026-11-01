import { norm } from '../ai/reviewers';

// "No invention" guard (spec §3). It deliberately looks only at what is
// unambiguous: digit-bearing tokens (numbers, percentages, years, dates, amounts)
// and capitalised proper-name runs. Ordinary words are never flagged, so a
// translation FR<->EN does not produce false positives.

interface Span {
  token: string;
  start: number;
  end: number;
  key: string;
}

// Words that legitimately appear in a rewrite or its translation (normalized form).
const ALLOW = new Set(
  (
    // months FR / EN
    'janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre ' +
    'january february march april may june july august september october november december ' +
    'jan feb mar apr jun jul aug sep sept oct nov dec janv fevr avr juil ' +
    // "present"
    'present presente actuel current ' +
    // section headings
    'experience experiences professionnelle professionnelles professional work employment history ' +
    'competences competence skills formation formations education langues languages profil profile ' +
    'summary resume resume projets projet projects project certifications certification diplomes ' +
    'interets interests loisirs hobbies contact references reference objectif objective apropos about ' +
    'technique techniques technical informatique additional informations information divers other ' +
    'parcours career benevolat volunteering volunteer awards distinctions publications ' +
    // languages & levels
    'anglais english francais french espagnol spanish allemand german arabe arabic italien italian ' +
    'courant fluent natif native bilingue bilingual ' +
    // generic job-title words
    'chef responsable manager management ingenieur engineer engineering developpeur developer ' +
    'directeur director lead head senior junior team equipe software web sales marketing consultant ' +
    'analyste analyst assistant stagiaire intern coordinateur coordinator specialist'
  ).split(/\s+/),
);

const PLACEHOLDER_RE = /\[(?:À COMPLÉTER|A COMPLETER|TO COMPLETE)[^\]]*\]/gi;

const NUMBER_RE =
  /(?<![\p{L}\d])\d+(?:[   .,]\d{3}(?!\d))*(?:[.,]\d+)?(?:\s?(?:%|€|\$|£|(?:pourcents?|percent|per cent)(?![\p{L}])))?/giu;

const WORD_RE = /\p{L}[\p{L}\p{M}'’-]*/gu;

function numberKey(raw: string): string {
  const pct = /(%|pourcents?|percent|per cent)$/i.test(raw);
  let n = raw
    .replace(/(%|€|\$|£|pourcents?|percent|per cent)$/i, '')
    .replace(/[\s  ]/g, '');
  n = /^\d{1,3}(?:[.,]\d{3})+$/.test(n) ? n.replace(/[.,]/g, '') : n.replace(',', '.');
  n = n.replace(/^0+(?=\d)/, '');
  return n + (pct ? '%' : '');
}

// Same-length masking keeps indices valid for redaction.
function mask(text: string): string {
  const blank = (m: string) => ' '.repeat(m.length);
  return text
    .replace(PLACEHOLDER_RE, blank)
    .replace(/^([ \t]*)(?:\d+[.)]|[-+•*])(?=\s)/gm, (m) => blank(m))
    .replace(/[*_`#>]/g, ' ');
}

function wordSet(text: string): Set<string> {
  return new Set(norm(text).match(/[\p{L}\d]+/gu) ?? []);
}

function isCapitalised(w: string): boolean {
  if (!/^\p{Lu}/u.test(w)) return false;
  return !(w.length >= 2 && w === w.toUpperCase()); // skip acronyms (SQL, AWS)
}

function scan(original: string, rewritten: string, answers: Record<string, string>): Span[] {
  const source = `${original}\n${Object.values(answers).join('\n')}`;
  const knownText = mask(source);
  const known = new Set<string>();
  for (const m of knownText.matchAll(NUMBER_RE)) known.add(numberKey(m[0]));
  const knownWords = wordSet(knownText);

  const text = mask(rewritten);
  const spans: Span[] = [];

  for (const m of text.matchAll(NUMBER_RE)) {
    const key = numberKey(m[0]);
    if (!known.has(key)) {
      const token = m[0];
      spans.push({ token, start: m.index!, end: m.index! + token.length, key: `n:${key}` });
    }
  }

  const novelWord = (w: string): boolean => {
    const n = norm(w);
    if (ALLOW.has(n)) return false;
    return n.split('-').some((p) => p && !ALLOW.has(p) && !knownWords.has(p));
  };

  let offset = 0;
  for (const line of text.split('\n')) {
    const words = [...line.matchAll(WORD_RE)];
    let i = 0;
    while (i < words.length) {
      if (!isCapitalised(words[i][0])) {
        i++;
        continue;
      }
      let j = i;
      while (
        j + 1 < words.length &&
        isCapitalised(words[j + 1][0]) &&
        /^[  ]$/.test(line.slice(words[j].index! + words[j][0].length, words[j + 1].index!))
      ) {
        j++;
      }
      let run = words.slice(i, j + 1);
      const before = line.slice(0, run[0].index!).trimEnd();
      const sentenceStart = before === '' || /[.!?]$/.test(before);
      if (sentenceStart && run.length >= 3 && novelWord(run[0][0])) run = run.slice(1);
      const flag =
        run.length >= 2 ? run.some((w) => novelWord(w[0])) : !sentenceStart && novelWord(run[0][0]);
      if (flag) {
        const start = run[0].index!;
        const last = run[run.length - 1];
        const end = last.index! + last[0].length;
        spans.push({
          token: line.slice(start, end),
          start: offset + start,
          end: offset + end,
          key: `w:${norm(line.slice(start, end))}`,
        });
      }
      i = j + 1;
    }
    offset += line.length + 1;
  }
  return spans.sort((a, b) => a.start - b.start);
}

/** Numbers, dates and proper names present in `rewritten` but in neither `original` nor `answers`. */
export function findInventions(
  original: string,
  rewritten: string,
  answers: Record<string, string>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of scan(original, rewritten, answers)) {
    if (seen.has(s.key)) continue;
    seen.add(s.key);
    out.push(s.token);
  }
  return out;
}

/** Replaces every detected invention in `rewritten` with `placeholder`. */
export function redactInventions(
  original: string,
  rewritten: string,
  answers: Record<string, string>,
  placeholder: string,
): string {
  let out = rewritten;
  for (const s of scan(original, rewritten, answers).reverse()) {
    out = out.slice(0, s.start) + placeholder + out.slice(s.end);
  }
  return out;
}
