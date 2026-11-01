import { norm } from './normalize';

// "No invention" guard (spec §3). Precision first: a false positive makes the
// redaction delete correct text, so only unambiguous things are checked:
//   1. digit-bearing tokens (numbers, percentages, amounts, years, dates, phones);
//   2. employer/organisation names, ONLY after an explicit cue.
// Everything else (verbs, headings, translated countries/degrees, tools) is ignored.

interface Span {
  token: string;
  start: number;
  end: number;
  key: string;
}

interface DigitTok extends Span {
  /** Extra keys a known token makes known (e.g. the year of a date). */
  also: string[];
  /** Alternative key under which a known value also makes this token known. */
  alt?: string;
}

const MONTHS: Record<string, number> = {
  janvier: 1, janv: 1, jan: 1, january: 1,
  fevrier: 2, fevr: 2, feb: 2, february: 2,
  mars: 3, mar: 3, march: 3,
  avril: 4, avr: 4, apr: 4, april: 4,
  mai: 5, may: 5,
  juin: 6, jun: 6, june: 6,
  juillet: 7, juil: 7, jul: 7, july: 7,
  aout: 8, aug: 8, august: 8,
  septembre: 9, sept: 9, sep: 9, september: 9,
  octobre: 10, oct: 10, october: 10,
  novembre: 11, nov: 11, november: 11,
  decembre: 12, dec: 12, december: 12,
};
const MONTH_ALT = [...Object.keys(MONTHS), 'février', 'août', 'décembre']
  .sort((a, b) => b.length - a.length)
  .join('|');

// Generic words never taken as evidence of an invented employer.
const ALLOW = new Set(
  (
    Object.keys(MONTHS).join(' ') +
    ' present presente actuel current anglais english francais french espagnol spanish ' +
    'allemand german arabe arabic italien italian ' +
    // FR/EN country and city equivalents
    'allemagne germany tunisie tunisia londres london munich munchen espagne spain italie italy ' +
    'suisse switzerland belgique belgium etats unis united states royaume uni kingdom france ' +
    'maroc morocco algerie algeria egypte egypt pays bas netherlands geneve geneva bruxelles ' +
    'brussels lisbonne lisbon vienne vienna tunis sfax sousse casablanca alger algiers caire cairo'
  ).split(/\s+/),
);
const STOP_FIRST = new Set('le la les l un une des du de the a an'.split(' '));
// Job-title stems, matched on whole normalized words (prefix only where the stem cannot
// start an unrelated word: "engineering", "expertise", "architecture" must not match).
const JOB_WORD_RES: RegExp[] = [
  /^ingenieur/, /^developpeu/, /^consultant/, /^direct(eur|rice)/, /^director/, /^chef/,
  /^responsable/, /^charge(e|es|s)?$/, /^technicien/, /^technician/, /^analystes?$/,
  /^analysts?$/, /^architectes?$/, /^architects?$/, /^administrat(eur|rice|or)/,
  /^stagiaire/, /^stages?$/, /^alternan/, /^apprentie?s?$/, /^apprentices?$/, /^freelance/,
  /^expert(e|es|s)?$/, /^assistante?s?$/, /^assistants?$/, /^manager/, /^engineers?$/,
  /^developers?$/, /^designers?$/, /^scientists?$/, /^intern(s|ship|ships)?$/, /^lead(er)?s?$/,
  /^heads?$/, /^officers?$/, /^specialist/, /^specialiste/, /^coordinat(eur|rice|or)s?$/,
  /^associates?$/, /^trainees?$/, /^contractors?$/, /^advis[eo]rs?$/, /^programmers?$/,
  /^recruiters?$/, /^recruteurs?$/, /^comptables?$/, /^accountants?$/, /^commercial$/,
  /^owners?$/,
];

const PLACEHOLDER_RE = /\[(?:À COMPLÉTER|A COMPLETER|TO COMPLETE)[^\]]*\]/gi;
const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const URL_RE = /(?:https?:\/\/|www\.)\S+/gi;
const PHONE_RE = /(?<![\p{L}\d])\+?\d[\d \u00a0\u202f.()\-]{7,}\d(?!\d)/gu;
const FULL_DATE_RE = /(?<!\d)(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)/g;
const ISO_DATE_RE = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
const MONTH_YEAR_RE = new RegExp(
  `(?<![\\p{L}])(${MONTH_ALT})\\.?[ \\u00a0]+(\\d{4})(?!\\d)`,
  'giu',
);
const MM_YYYY_RE = /(?<!\d)(0?[1-9]|1[0-2])[/.-](\d{4})(?!\d)/g;
const YYYY_MM_RE = /(?<!\d)(\d{4})[/.-](0[1-9]|1[0-2])(?!\d)/g;

// A 3-digit group after a separator is a thousands group ("2,000" = "2.000" = "2 000"
// = 2000); otherwise ',' or '.' is a decimal separator ("2,5" = "2.5").
const NUMBER_RE = new RegExp(
  String.raw`(?<![\p{L}\d])(\d{1,3}(?:[ \u00a0\u202f.,]\d{3}(?!\d))+|\d+)(?:[.,](\d+))?` +
    String.raw`(?:[ \u00a0\u202f]?(Mrd|Md|M|[kK]|[Mm]illions?|[Mm]illiers?|[Mm]ille|[Mm]illiards?|[Tt]housand|[Bb]illions?)(?![\p{L}\d]))?` +
    String.raw`(?:[ \u00a0\u202f]?(?:%|[Pp]our[ \u00a0]?cent|[Pp]ercent|[Pp]er cent)(?![\p{L}])` +
    String.raw`|[ \u00a0\u202f]?(?:€|\$|£|[Ee]uros?|EUR|USD|[Dd]ollars?)(?![\p{L}]))?`,
  'gu',
);

function multiplier(suffix: string | undefined): number {
  if (!suffix) return 1;
  if (/^(Mrd|Md|[Mm]illiards?|[Bb]illions?)$/.test(suffix)) return 1e9;
  if (/^(M|[Mm]illions?)$/.test(suffix)) return 1e6;
  return 1e3;
}

function blank(m: string): string {
  return ' '.repeat(m.length);
}

// Same-length masking keeps indices valid for redaction. Emails and URLs are never scanned.
function mask(text: string): string {
  return text
    .replace(PLACEHOLDER_RE, blank)
    .replace(EMAIL_RE, blank)
    .replace(URL_RE, blank)
    .replace(/^([ \t]*)(?:\d+[.)]|[-+•*])(?=\s)/gm, blank)
    .replace(/[*_`#>]/g, ' ');
}

function normPhone(raw: string): string {
  let d = raw.replace(/\D/g, '').replace(/^00/, '');
  if (/^33\d{9}$/.test(d)) d = `0${d.slice(2)}`;
  return d;
}

function isPhone(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return false;
  if (!raw.startsWith('+')) {
    const groups = raw.split(/\D+/).filter(Boolean);
    if (groups.some((g) => g.length === 4 && +g >= 1900 && +g <= 2100)) return false;
  }
  return true;
}

function pad(n: number | string): string {
  return String(n).padStart(2, '0');
}

// A long digit run read as a phone is also an amount ("120 000 000" == "120M").
function nForm(raw: string): string {
  return `n:${String(Number(raw.replace(/\D/g, '')))}`;
}

function digitTokens(masked: string): DigitTok[] {
  const toks: DigitTok[] = [];
  let work = masked;
  const take = (
    re: RegExp,
    make: (g: string[]) => { key: string; also: string[]; alt?: string } | null,
  ): void => {
    work = work.replace(re, (...args: unknown[]) => {
      const m = args[0] as string;
      const offset = args[args.length - 2] as number;
      const g = args.slice(1, args.length - 2) as string[];
      const r = make([m, ...g]);
      if (!r) return m;
      toks.push({
        token: m,
        start: offset,
        end: offset + m.length,
        key: r.key,
        also: r.also,
        alt: r.alt,
      });
      return blank(m);
    });
  };

  take(PHONE_RE, (g) =>
    isPhone(g[0])
      ? { key: `p:${normPhone(g[0])}`, also: [nForm(g[0])], alt: nForm(g[0]) }
      : null,
  );
  take(ISO_DATE_RE, (g) => ({
    key: `d:${g[1]}-${g[2]}-${g[3]}`,
    also: [`y:${g[1]}`, `d:${g[1]}-${g[2]}`, `n:${+g[3]}`],
  }));
  take(FULL_DATE_RE, (g) => ({
    key: `d:${g[3]}-${pad(g[2])}-${pad(g[1])}`,
    also: [`y:${g[3]}`, `d:${g[3]}-${pad(g[2])}`, `n:${+g[1]}`],
  }));
  take(MONTH_YEAR_RE, (g) => {
    const mo = MONTHS[norm(g[1])];
    return mo ? { key: `d:${g[2]}-${pad(mo)}`, also: [`y:${g[2]}`] } : null;
  });
  take(MM_YYYY_RE, (g) => ({ key: `d:${g[2]}-${pad(g[1])}`, also: [`y:${g[2]}`] }));
  take(YYYY_MM_RE, (g) => ({ key: `d:${g[1]}-${g[2]}`, also: [`y:${g[1]}`] }));

  for (const m of work.matchAll(NUMBER_RE)) {
    const int = m[1].replace(/\D/g, '');
    const v = parseFloat(`${int}${m[2] ? `.${m[2]}` : ''}`) * multiplier(m[3]);
    const value = String(Number(v.toFixed(6)));
    toks.push({
      token: m[0],
      start: m.index!,
      end: m.index! + m[0].length,
      key: `n:${value}`,
      also: [],
    });
  }
  return toks;
}

// Bare years are plain numbers; make them comparable with the year of a date.
function knownKeys(source: string): Set<string> {
  const known = new Set<string>();
  for (const t of digitTokens(mask(source))) {
    known.add(t.key);
    for (const a of t.also) known.add(a);
    if (/^n:\d{4}$/.test(t.key)) known.add(`y:${t.key.slice(2)}`);
  }
  return known;
}

function isKnownDigit(t: DigitTok, known: Set<string>): boolean {
  if (known.has(t.key)) return true;
  if (t.alt && known.has(t.alt)) return true;
  // A date's year is a number too: "2020" is known if a date in 2020 was.
  if (t.key.startsWith('n:') && known.has(`y:${t.key.slice(2)}`)) return true;
  return false;
}

const NAME_SRC =
  String.raw`\p{Lu}[\p{L}\p{M}\d'’&-]*(?:[ \u00a0]+(?:&[ \u00a0]+)?\p{Lu}[\p{L}\p{M}\d'’&-]*)*`;
// "chez" and "@" are unconditional; "pour/for/à/at" also introduce countries, cities, teams,
// tools, so they count only when a job-title word appears earlier on the same line.
const CUE_RE = new RegExp(
  String.raw`(?<![\p{L}\d])([Cc]hez|à|pour|at|for)[ \u00a0]+(${NAME_SRC})|@(${NAME_SRC})`,
  'gu',
);
const SEP_RE = new RegExp(String.raw`(?:^|[ \u00a0])[—–|-][ \u00a0]+(${NAME_SRC})`, 'gu');

function wordSet(text: string): Set<string> {
  return new Set(norm(text).match(/[\p{L}\d]+/gu) ?? []);
}

function hasJobWord(prefix: string): boolean {
  return (norm(prefix).match(/[\p{L}]+/gu) ?? []).some((w) => JOB_WORD_RES.some((re) => re.test(w)));
}

interface KnownNames {
  norm: string;
  words: Set<string>;
}

function knownNames(text: string): KnownNames {
  const masked = mask(text);
  return { norm: norm(masked), words: wordSet(masked) };
}

function nameSpans(masked: string, source: string, extraKnown: string): Span[] {
  // The offer (extraKnown) only excuses the WEAK cues (pour/for/à/at): "Développeur
  // pour Globex" may describe the target job, but "chez Globex", "@Globex" or
  // "Développeur — Globex" claim an employer, so only the CV and answers count there.
  const strict = knownNames(source);
  const lenient = extraKnown.trim() ? knownNames(`${source}\n${extraKnown}`) : strict;
  const novel = (w: string, known: KnownNames): boolean =>
    norm(w)
      .split(/['’-]/)
      .filter(Boolean)
      .some((p) => !known.words.has(p) && !ALLOW.has(p));

  const out = new Map<number, Span>();
  const consider = (name: string, start: number, known: KnownNames): void => {
    const clean = name.replace(/[&'’-]+$/, '');
    const words = clean.split(/[ \u00a0]+/).filter((w) => w !== '&');
    if (words.length === 0 || STOP_FIRST.has(norm(words[0]))) return;
    if (words.every((w) => ALLOW.has(norm(w)))) return;
    if (known.norm.includes(norm(clean))) return;
    if (!words.some((w) => novel(w, known))) return;
    out.set(start, {
      token: clean,
      start,
      end: start + clean.length,
      key: `w:${norm(clean)}`,
    });
  };

  for (const m of masked.matchAll(CUE_RE)) {
    const name = m[2] ?? m[3];
    const weak = m[1] !== undefined && m[1].toLowerCase() !== 'chez';
    if (weak) {
      const lineStart = masked.lastIndexOf('\n', m.index!) + 1;
      if (!hasJobWord(masked.slice(lineStart, m.index!))) continue;
    }
    consider(name, m.index! + m[0].length - name.length, weak ? lenient : strict);
  }
  let offset = 0;
  for (const line of masked.split('\n')) {
    for (const m of line.matchAll(SEP_RE)) {
      if (!hasJobWord(line.slice(0, m.index!))) continue;
      consider(m[1], offset + m.index! + m[0].length - m[1].length, strict);
    }
    offset += line.length + 1;
  }
  return [...out.values()];
}

function scan(
  original: string,
  rewritten: string,
  answers: Record<string, string>,
  extraKnown: string,
): Span[] {
  const source = `${original}\n${Object.values(answers).join('\n')}`;
  const known = knownKeys(source);
  const masked = mask(rewritten);
  const spans: Span[] = digitTokens(masked).filter((t) => !isKnownDigit(t, known));
  spans.push(...nameSpans(masked, source, extraKnown));
  return spans.sort((a, b) => a.start - b.start);
}

/**
 * Numbers, dates, phones and cue-introduced employer names present in `rewritten`
 * but in neither `original` nor `answers`.
 *
 * `extraKnown` (the job offer) only whitelists names after the weak cues ("pour",
 * "for", "à", "at"), never after "chez", "@" or a dash after a job title, and never numbers.
 *
 * Known limits:
 * - The numeric check is SET MEMBERSHIP, not contextual: a changed number whose new
 *   value appears elsewhere in the CV (3 -> 8 when an 8 exists somewhere) passes.
 * - Employer names are detected only after a cue ("chez", "à", "pour", "at", "for",
 *   "@", or a dash/pipe after a job-title line). Acronym-only employers and
 *   cue-less names are NOT detected.
 */
export function findInventions(
  original: string,
  rewritten: string,
  answers: Record<string, string>,
  extraKnown = '',
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of scan(original, rewritten, answers, extraKnown)) {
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
  extraKnown = '',
): string {
  let out = rewritten;
  for (const s of scan(original, rewritten, answers, extraKnown).reverse()) {
    out = out.slice(0, s.start) + placeholder + out.slice(s.end);
  }
  return out;
}
