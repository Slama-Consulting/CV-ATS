// DEV ONLY: mounts the real offers screen (renderJobsOffers) with fake listings, hostile text
// included, and a fake report generator, for visual checks without a key or a network.
// Not imported by the production entry (src/main.ts); used by dev/offers-demo.html.
import './styles.css';
import { defaultProfile } from '../search/profile';
import type { Decision, Listing, ScoredListing } from '../search/types';
import { setLang } from '../i18n';
import { h, focusHeading } from './dom';
import { renderJobsOffers, type JobsOffersView } from './screens/jobsOffers';
import type { AppState, JobsState } from './state';

const REPORT = `Score des règles : 4,2/5 (Postuler)

## A. Résumé du rôle
Mission Android Kotlin de six mois chez un grand compte, équipe de huit personnes.

## B. Correspondance avec votre CV
| Exigence | Importance | Correspondance | Extrait du CV |
| --- | --- | --- | --- |
| Kotlin | forte | forte | Référent technique Android chez Valeo |
| Jetpack Compose | moyenne | moyenne | Compose sur deux applications |

## C. Niveau et stratégie
Niveau senior demandé : cohérent avec votre parcours.

## D. Tarif et demande
Tarif dans votre fourchette.

## E. Plan de personnalisation
- Mettre Compose en tête du CV.

## F. Plan d'entretien
- Préparer un exemple de migration.

## G. Légitimité de l'annonce
non évalué : aucune recherche`;

const HOSTILE = '<img src=x onerror=alert(1)> Développeur Android (CDI/Freelance) <b>senior</b>';

function entry(l: Partial<Listing> & { id: string; title: string }, score: number, decision: Decision, reasons: string[] = [], report?: string): ScoredListing {
  const listing: Listing = { sourceId: 'free-work', contract: 'freelance', remote: 'full', description: 'desc', lang: 'fr', ...l };
  return { listing, rule: { score, decision, parts: { fit: 3, remote: 3, rate: 3 }, reasons }, ...(report ? { report } : {}) };
}

export function startOffersDemo(): void {
  const q = new URLSearchParams(location.search);
  setLang(q.get('lang') === 'en' ? 'en' : 'fr');
  const hasKey = q.get('key') !== '0';
  const day = 86_400_000;
  const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * day).toISOString().slice(0, 10);

  const listings: ScoredListing[] = [
    entry({ id: 'fw:1', title: 'Développeur Android Senior Kotlin / Compose', company: 'Acme Mobile', rate: { min: 490, max: 560, unit: 'day', currency: 'EUR' }, remote: 'partial', onSiteDaysPerWeek: 2, postedAt: iso(3), url: 'https://www.free-work.com/fr/tech-it/job/1' }, 4.4, 'apply'),
    entry({ id: 'fw:2', title: 'Tech Lead Android', via: 'Winside Technology', rate: { min: 520, unit: 'day', currency: 'EUR' }, remote: 'full', postedAt: iso(9) }, 4.0, 'apply', [], REPORT),
    entry({ id: 'ap:3', sourceId: 'apec', title: 'Architecte mobile', company: 'Banque Exemple', rate: { min: 55000, max: 65000, unit: 'year', currency: 'EUR' }, remote: 'unknown', postedAt: iso(1) }, 3.7, 'consider', ['search.reason.remoteUnknown']),
    entry({ id: 'in:4', sourceId: 'indeed', title: HOSTILE, company: '<script>alert(2)</script>', remote: 'partial', onSiteDaysPerWeek: 3, url: 'javascript:alert(3)' }, 3.2, 'research', ['search.reason.rateUnknown']),
    entry({ id: 'in:5', sourceId: 'indeed', title: 'Développeur Java Spring', company: 'Industrie SA', rate: { min: 350, max: 400, unit: 'day', currency: 'EUR' }, remote: 'none', postedAt: iso(45) }, 2.3, 'pass', ['search.reason.capNoRemote', 'search.reason.capRateBelowFloor']),
  ];
  const j: JobsState = {
    profile: defaultProfile(),
    titlesSuggested: [],
    customSources: [],
    listings,
    selected: q.get('pick') === '1' ? ['fw:1', 'in:4', 'in:5'] : [],
    dossiers: {},
    cvText: 'CV de démonstration',
    engineCheck: 'done',
    titlesReady: true,
    refining: false,
    drafts: { title: '', siteLabel: '', siteUrl: '' },
    offersUi: { decisions: ['apply', 'consider', 'research', 'pass'], sort: 'score', expanded: q.get('open') === '1' ? ['fw:2', 'fw:1'] : [] },
  };
  const state = { jobs: j } as unknown as AppState;
  const pending = new Set<string>();
  const names: Record<string, string> = { 'free-work': 'Free-Work', apec: 'APEC', indeed: 'Indeed' };
  let view: JobsOffersView | undefined;

  const main = h('main', { id: 'main', class: 'app-main' });
  document.getElementById('app')!.replaceChildren(h('div', { class: 'app' }, main));
  view = renderJobsOffers(state, {
    hasKey: () => hasKey,
    sourceName: (id) => names[id] ?? id,
    now: () => Date.now(),
    reportCost: () => (q.get('lang') === 'en' ? 'Estimated cost: about ~EUR 0.03, up to EUR 0.62 at most for this report.' : 'Coût estimé : environ ~0,03 €, jusqu’à 0,62 € au maximum pour ce rapport.'),
    dossierCost: (n) =>
      q.get('lang') === 'en'
        ? `Estimated cost: about ~EUR ${(n * 0.04).toFixed(2)}, up to EUR ${(n * 0.8).toFixed(2)} at most for ${n} dossier(s) (tailored CV and letter), billed to your Anthropic account.`
        : `Coût estimé : environ ~${(n * 0.04).toFixed(2).replace('.', ',')} €, jusqu’à ${(n * 0.8).toFixed(2).replace('.', ',')} € au maximum pour ${n} dossier(s) (CV adapté et lettre), facturé sur votre compte Anthropic.`,
    isPending: (id) => pending.has(id),
    reportError: () => undefined,
    generateReport: (id) => {
      pending.add(id);
      view?.refreshReport(id);
      setTimeout(() => {
        pending.delete(id);
        const s = listings.find((x) => x.listing.id === id);
        if (s) s.report = REPORT;
        view?.refreshReport(id);
      }, 900);
    },
    startDossiers: () => undefined,
    backToCriteria: () => undefined,
    newSearch: () => undefined,
  });
  main.replaceChildren(view.el);
  focusHeading(view.heading);
}
