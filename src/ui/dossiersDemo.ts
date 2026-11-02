// DEV ONLY: mounts the real dossiers screen (renderJobsDossiers) with fake offers and a fake
// generator, hostile model text included, for visual checks without a key or a network.
// Not imported by the production entry (src/main.ts); used by dev/dossiers-demo.html.
// Query: ?lang=en, &key=0 (no key), &state=inputs | results | error, &tab=letter
import './styles.css';
import { defaultProfile } from '../search/profile';
import type { Decision, Listing, ScoredListing } from '../search/types';
import { setLang } from '../i18n';
import { h, focusHeading } from './dom';
import { renderJobsDossiers, type DossierPhase, type JobsDossiersView } from './screens/jobsDossiers';
import type { AppState, DossierState, JobsState } from './state';

const CV = `# Walid Slama
walid@example.com · Paris

## Profil
Développeur Android senior, Kotlin et Jetpack Compose, dix ans d'applications grand public.

## Expérience
### Référent technique Android — Valeo (2021 - 2025)
- Architecture **Compose** sur deux applications embarquées.
- Migration de Java vers Kotlin, revue de code, mentorat de quatre développeurs.

### Développeur Android — [À COMPLÉTER : entreprise] (2017 - 2021)
- Applications de paiement, tests automatisés.

<script>alert(1)</script> [lien](javascript:alert(1))`;

const BODY = Array.from({ length: 38 }, (_, i) =>
  i % 9 === 8
    ? '\n\nLa mission décrit une équipe de huit personnes et une application Android en Kotlin et Compose.'
    : ' Mon parcours chez Valeo m’a appris à tenir une architecture claire sur la durée.',
).join('');

const LETTER = `Walid Slama
walid@example.com
Paris

Madame, Monsieur,

${BODY}

[À COMPLÉTER : pourquoi cette mission]

Je vous prie d’agréer mes salutations distinguées.

Walid Slama`;

function entry(l: Partial<Listing> & { id: string; title: string }, score: number, decision: Decision): ScoredListing {
  const listing: Listing = { sourceId: 'free-work', contract: 'freelance', remote: 'full', description: 'desc', lang: 'fr', ...l };
  return { listing, rule: { score, decision, parts: { fit: 3, remote: 3, rate: 3 }, reasons: [] } };
}

export function startDossiersDemo(): void {
  const q = new URLSearchParams(location.search);
  const en = q.get('lang') === 'en';
  setLang(en ? 'en' : 'fr');
  const hasKey = q.get('key') !== '0';
  const mode = q.get('state') ?? 'inputs';
  const listings: ScoredListing[] = [
    entry({ id: 'fw:1', title: 'Développeur Android Senior Kotlin / Compose', company: 'Acme Mobile' }, 4.4, 'apply'),
    entry({ id: 'fw:2', title: 'Tech Lead Android', via: 'Winside Technology' }, 4.0, 'apply'),
    entry({ id: 'ap:3', sourceId: 'apec', title: '<img src=x onerror=alert(1)> Architecte mobile', company: 'Banque Exemple' }, 3.7, 'consider'),
  ];
  const tab = q.get('tab') === 'letter' ? 'letter' : 'cv';
  const fresh = (): DossierState => ({ status: 'idle', inputs: { why: '', firstMove: '' } });
  const dossiers: Record<string, DossierState> = { 'fw:1': fresh(), 'fw:2': fresh(), 'ap:3': fresh() };
  if (mode === 'inputs') dossiers['fw:1']!.inputs.why = 'Le produit est utilisé par des millions de conducteurs : je veux y travailler.';
  if (mode === 'results') {
    dossiers['fw:1'] = { status: 'done', cv: CV, letter: LETTER, inputs: { why: '', firstMove: '' }, tab };
  }
  if (mode === 'error') {
    dossiers['fw:1'] = { status: 'done', letter: LETTER, cvError: 'no_credit', inputs: { why: '', firstMove: '' }, tab: 'cv' };
    dossiers['fw:2'] = { status: 'error', cvError: 'network', letterError: 'network', inputs: { why: '', firstMove: '' } };
  }
  const j: JobsState = {
    profile: defaultProfile(),
    titlesSuggested: [],
    customSources: [],
    listings,
    selected: ['fw:1', 'fw:2', 'ap:3'],
    dossiers,
    cvText: CV,
    engineCheck: 'done',
    titlesReady: true,
    refining: false,
    drafts: { title: '', siteLabel: '', siteUrl: '' },
    offersUi: { decisions: ['apply', 'consider', 'research', 'pass'], sort: 'score', expanded: [] },
  };
  const state = { jobs: j } as unknown as AppState;
  const phase = new Map<string, DossierPhase>();
  if (mode === 'inputs') phase.set('ap:3', 'running');
  let view: JobsDossiersView | undefined;

  const run = (id: string): void => {
    phase.set(id, 'running');
    view?.refresh(id);
    setTimeout(() => {
      phase.delete(id);
      const d = dossiers[id]!;
      d.cv ??= CV;
      d.letter ??= LETTER;
      d.cvError = undefined;
      d.letterError = undefined;
      d.status = 'done';
      view?.refresh(id);
    }, 1200);
  };

  const main = h('main', { id: 'main', class: 'app-main' });
  document.getElementById('app')!.replaceChildren(h('div', { class: 'app' }, main));
  view = renderJobsDossiers(state, {
    hasKey: () => hasKey,
    cost: (n) =>
      en
        ? `Estimated cost: about ~EUR ${(n * 0.04).toFixed(2)}, up to EUR ${(n * 0.8).toFixed(2)} at most for ${n} dossier(s) (tailored CV and letter), billed to your Anthropic account.`
        : `Coût estimé : environ ~${(n * 0.04).toFixed(2).replace('.', ',')} €, jusqu’à ${(n * 0.8).toFixed(2).replace('.', ',')} € au maximum pour ${n} dossier(s) (CV adapté et lettre), facturé sur votre compte Anthropic.`,
    phase: (id) => phase.get(id) ?? 'idle',
    prepare: run,
    prepareAll: () => listings.forEach((s) => (dossiers[s.listing.id]!.status !== 'done' ? run(s.listing.id) : undefined)),
    download: () => window.alert('PDF (demo)'),
    backToOffers: () => undefined,
    backToCriteria: () => undefined,
  });
  main.replaceChildren(view.el);
  focusHeading(view.heading);
}
