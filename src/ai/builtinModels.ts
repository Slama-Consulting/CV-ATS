// Built-in model CV styles: usable without a key (applied locally) and with a
// key (the AI restructures the CV after them). Names and descriptions are i18n keys.
import type { ModelStyle } from './modelCv';

export interface BuiltinModel {
  id: string;
  nameKey: string;
  descKey: string;
  style: ModelStyle;
}

export const BUILTIN_MODELS: readonly BuiltinModel[] = [
  {
    id: 'classic',
    nameKey: 'model.builtin.classic.name',
    descKey: 'model.builtin.classic.desc',
    style: {
      columns: 1,
      palette: ['#1f3a5f', '#8a9bb0', '#e9eef4'],
      fonts: { heading: 'serif', body: 'serif' },
      sectionOrder: ['Profil', 'Expérience', 'Formation', 'Compétences', 'Langues'],
      tone: 'sobre, factuel',
      maxWords: 600,
    },
  },
  {
    id: 'modern',
    nameKey: 'model.builtin.modern.name',
    descKey: 'model.builtin.modern.desc',
    style: {
      columns: 1,
      palette: ['#0f6e6e', '#9cc9c4', '#eef6f5'],
      fonts: { heading: 'sans', body: 'sans' },
      sectionOrder: ['Profil', 'Compétences', 'Expérience', 'Projets', 'Formation', 'Langues'],
      tone: 'direct, orienté résultats',
      maxWords: 500,
    },
  },
  {
    id: 'twocol',
    nameKey: 'model.builtin.twocol.name',
    descKey: 'model.builtin.twocol.desc',
    style: {
      columns: 2,
      palette: ['#5b2a86', '#c9b3dd', '#f4eef9'],
      fonts: { heading: 'sans', body: 'sans' },
      sectionOrder: ['Profil', 'Compétences', 'Langues', 'Expérience', 'Formation'],
      tone: 'concis',
      maxWords: 450,
    },
  },
];
