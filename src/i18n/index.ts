import type { Lang } from '../types';
import { fr } from './fr';
import { en } from './en';

const dictionaries: Record<Lang, Record<string, string>> = { fr, en };

function detectLang(): Lang {
  const nav = typeof navigator !== 'undefined' ? navigator.language : '';
  return nav && nav.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

// En mémoire uniquement : pas de localStorage.
let current: Lang = detectLang();

export function setLang(l: Lang): void {
  current = l;
}

export function getLang(): Lang {
  return current;
}

type Vars = Record<string, string | number>;

// One pass with a function replacer: values are inserted literally (no `$&`,
// `$'`, `$$` patterns) and a value containing "{name}" is never re-expanded.
function fill(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : m,
  );
}

export function t(key: string, vars?: Vars): string {
  return fill(dictionaries[current][key] ?? key, vars);
}

// Lookup in a given language without touching the current UI language.
export function tFor(lang: Lang, key: string, vars?: Vars): string {
  return fill(dictionaries[lang][key] ?? key, vars);
}
