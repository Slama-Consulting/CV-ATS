// DEV ONLY: replays a fake event sequence on a scene, for visual checks.
// Not imported by the production entry (src/main.ts); used by dev/scene-demo.html.
import { setLang } from '../i18n';
import type { PipelineEvent } from '../pipeline/pipeline';
import { AiError, type RoomId } from '../types';
import type { ScoreResult } from '../core/score';
import { mountScene, type Scene } from '../ui/screens/scene';

export type DemoVariant = 'full' | 'nokey' | 'error';

const SCORE: ScoreResult = { total: 58, kind: 'full', parts: { ats: 20, keywords: 18, reviewers: 20 } };
const AFTER: ScoreResult = { total: 81, kind: 'full', parts: { ats: 27, keywords: 26, reviewers: 28 } };

const LINES: Record<RoomId, string[]> = {
  ats: ['mot-clé manquant : Python', 'mot-clé manquant : SQL', 'Intitulé de section inhabituel (« Mon parcours »)'],
  recruiter: ['« Responsable de divers projets » : aucun résultat chiffré', 'Le titre ne dit pas le poste visé'],
  managerCeo: ['« Gestion d’équipe » : taille de l’équipe absente', 'Impact business introuvable dans les 3 premières lignes'],
  colleagueRival: ['Un autre candidat citerait la stack exacte', '<img src=x onerror=alert(1)> reste du texte'],
  reportScore: ['Force : 6 ans dans le secteur', 'Faiblesse : aucun chiffre', 'Faiblesse : mots-clés manquants'],
  writer: ['Réécriture des puces avec verbes d’action'],
};

export function demoEvents(variant: DemoVariant = 'full'): PipelineEvent[] {
  const ev: PipelineEvent[] = [];
  for (const room of ['ats', 'recruiter', 'managerCeo', 'colleagueRival', 'reportScore', 'writer'] as RoomId[]) {
    ev.push({ type: 'room_started', room });
    const ai = room === 'recruiter' || room === 'managerCeo' || room === 'colleagueRival' || room === 'writer';
    if (variant === 'nokey' && ai) {
      ev.push({ type: 'room_done', room, result: { room, verdict: 'needs_key', findings: [] } });
      continue;
    }
    if (variant === 'error' && room === 'managerCeo') {
      ev.push({ type: 'room_error', room, error: new AiError('rate_limit') });
      continue;
    }
    for (const line of LINES[room]) ev.push({ type: 'room_progress', room, line });
    if (room === 'writer') ev.push({ type: 'needs_answers', questions: [{ id: 'q1', question: 'Taille de l’équipe ?' }] });
    ev.push({ type: 'room_done', room, result: { room, verdict: 'ok', findings: [] } });
  }
  ev.push({ type: 'finished', score: variant === 'nokey' ? SCORE : AFTER, before: SCORE, cv: variant === 'nokey' ? '' : 'cv' });
  return ev;
}

/** Feeds the events with a delay; returns a cancel function. */
export function runDemo(scene: Scene, events = demoEvents(), stepMs = 900): () => void {
  let i = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = () => {
    if (i >= events.length) return;
    const e = events[i++];
    scene.handle(e);
    const pause = e.type === 'room_started' ? stepMs * 2.2 : e.type === 'needs_answers' ? stepMs * 3 : stepMs;
    timer = setTimeout(next, pause);
  };
  timer = setTimeout(next, stepMs);
  return () => clearTimeout(timer);
}

export function startDemoPage(root: HTMLElement = document.getElementById('app')!): void {
  const params = new URLSearchParams(location.search);
  setLang(params.get('lang') === 'en' ? 'en' : 'fr');
  const variant = (params.get('variant') as DemoVariant) ?? 'full';
  const stepMs = Number(params.get('step') ?? 900);
  let scene: Scene | undefined;
  let cancel = () => {};
  const start = () => {
    cancel();
    scene?.destroy();
    // ?instant=1 forces reduced motion (handy when the tab is throttled in the background).
    const instant = params.get('instant') === '1';
    const mm = (q: string) =>
      instant && q.includes('reduce')
        ? ({ ...window.matchMedia(q), matches: true, media: q, addEventListener() {}, removeEventListener() {} } as MediaQueryList)
        : window.matchMedia(q);
    scene = mountScene(root, undefined, { matchMedia: mm });
    cancel = runDemo(scene, demoEvents(variant), stepMs);
  };
  document.getElementById('replay')?.addEventListener('click', start);
  start();
  (window as unknown as { __scene?: () => Scene | undefined }).__scene = () => scene;
}
