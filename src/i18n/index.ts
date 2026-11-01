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

export function t(key: string, vars?: Record<string, string | number>): string {
  const template = dictionaries[current][key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in vars ? String(vars[name]) : m,
  );
}

// Lookup in a given language without touching the current UI language.
export function tFor(lang: Lang, key: string): string {
  return dictionaries[lang][key] ?? key;
}
