// DEV ONLY: mounts the real app with a fake AI client and a scripted pipeline,
// for visual checks of every screen without an API key or network.
// Not imported by the production entry (src/main.ts); used by dev/app-demo.html.
import './styles.css';
import type { AiClient } from '../ai/client';
import type { ScoreResult } from '../core/score';
import { setLang } from '../i18n';
import type { PipelineEvent, PipelineInput, Question } from '../pipeline/pipeline';
import { demoEvents } from '../scene/demo';
import { AiError, type Finding } from '../types';
import { createApp } from './app';

const CV = `# Jane Doe
Développeuse Python · jane@example.com · Lyon

## Expérience
### Développeuse back-end, Acme (2019 - 2023)
- Conçu une API de facturation utilisée par **[À COMPLÉTER : nombre de clients]** clients
- Réduit le temps de traitement des lots de *40 %* grâce à un cache Redis
- Encadré [À COMPLÉTER : taille de l'équipe] développeurs juniors

## Compétences
- Python, SQL, Docker, tests automatisés
- Profil : [linkedin.com/in/jane](https://linkedin.com/in/jane)

## Formation
1. Master informatique, Université Lyon 1 (2019)
`;

const FINDINGS: Finding[] = [
  { quote: 'Responsable de divers projets', problem: 'Aucun résultat chiffré : on ne sait pas ce que vous avez produit.', flaggedBy: ['Recruteur pressé (30 secondes)', 'PDG'], severity: 5 },
  { quote: '', problem: 'mot-clé manquant : Kubernetes', flaggedBy: ['keywords'], severity: 4 },
  { quote: 'Mon parcours', problem: 'Intitulé de section inhabituel.', flaggedBy: ['ats'], severity: 3 },
  { quote: '<img src=x onerror=alert(1)>', problem: 'Le texte hostile reste du texte.', flaggedBy: ['Autre candidat'], severity: 3 },
  { quote: 'Gestion d’équipe', problem: 'Taille de l’équipe absente.', flaggedBy: ['Responsable du recrutement'], severity: 3 },
  { quote: 'Passionnée', problem: 'Adjectif creux, sans preuve.', flaggedBy: ['Collègue'], severity: 2 },
];

const SAMPLE_CV =
  'Jane Doe\njane@example.com · 06 12 34 56 78\nExpérience\nDéveloppeuse Python chez Acme 2019 - 2023\nResponsable de divers projets\nCompétences : Python, SQL, Docker, tests automatisés.';
const SAMPLE_OFFER =
  "Nous recherchons un développeur Python confirmé pour rejoindre notre équipe produit. Vous serez en charge de nos API et vous travaillerez avec Kubernetes, SQL et la CI/CD.";

export function startAppDemo(root: HTMLElement = document.getElementById('app')!): void {
  const params = new URLSearchParams(location.search);
  setLang(params.get('lang') === 'en' ? 'en' : 'fr');
  const stepMs = Number(params.get('step') ?? 400);
  const writerFails = params.get('writer') === 'fail';

  const client: AiClient = {
    complete: async () => '',
    probe: async () => {},
    estimateCostEur: (chars, out) => ((chars / 3.5) * 1 + out * 5) / 1e6 * 0.92,
  };
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  const pipeline = async (
    input: PipelineInput,
    emit: (e: PipelineEvent) => void,
    ask: (q: Question[]) => Promise<Record<string, string>>,
  ) => {
    const before: ScoreResult = { total: 58, kind: 'full', parts: { ats: 20, keywords: 18, reviewers: 20 } };
    const after: ScoreResult = { total: 81, kind: 'full', parts: { ats: 27, keywords: 26, reviewers: 28 } };
    for (const e of demoEvents(input.client ? 'full' : 'nokey')) {
      if (e.type === 'finished') break;
      if (e.type === 'needs_answers') {
        emit(e);
        await ask(e.questions);
        continue;
      }
      if (e.type === 'room_done' && e.room === 'reportScore') {
        emit({ ...e, result: { ...e.result, findings: FINDINGS } });
      } else emit(e);
      await sleep(e.type === 'room_started' ? stepMs * 2 : stepMs);
    }
    if (!input.client) {
      const partial: ScoreResult = { total: 47, kind: 'partial', parts: { ats: 18, keywords: 10 } };
      emit({ type: 'finished', score: partial, before: partial, cv: '' });
    } else if (writerFails) {
      emit({ type: 'room_error', room: 'writer', error: new AiError('rate_limit') });
      emit({ type: 'finished', score: before, before, cv: '' });
    } else {
      emit({ type: 'finished', score: after, before, cv: CV });
    }
  };

  createApp(root, {
    createClient: () => client,
    runPipeline: pipeline as never,
  });

  if (params.get('prefill') === '1') {
    const set = (id: string, v: string) => {
      const el = document.getElementById(id) as HTMLTextAreaElement | HTMLInputElement | null;
      if (!el) return;
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };
    set('cv-text', SAMPLE_CV);
    set('offer-text', SAMPLE_OFFER);
    if (params.get('key') === '1') set('api-key', 'demo-key-not-real');
  }
}
