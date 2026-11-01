// @vitest-environment jsdom
// Screens 4 and 5 of "find missions": the scored offers list, the choice of offers (same view)
// and the on-demand evaluation report. Two layers: renderJobsOffers driven directly (state and
// stubs), and the whole app through createApp with fake deps (no network, no timers).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '../../src/ai/client';
import { estimateDossierCostRangeEur } from '../../src/dossier/dossier';
import { setLang } from '../../src/i18n';
import { fr } from '../../src/i18n/fr';
import { setSourceLabelResolver } from '../../src/scene/searchEvents';
import type { SearchResult } from '../../src/search/orchestrator';
import { defaultProfile } from '../../src/search/profile';
import { estimateReportCostEur } from '../../src/search/report';
import { RUNS_KEY } from '../../src/search/store';
import type { Decision, Listing, ScoredListing } from '../../src/search/types';
import { AiError } from '../../src/types';
import { createApp, type AppDeps } from '../../src/ui/app';
import { formatEur } from '../../src/ui/cvInput';
import { renderJobsOffers, sortListings, type JobsOffersActions } from '../../src/ui/screens/jobsOffers';
import type { AppState, JobsState } from '../../src/ui/state';

const CV_TEXT =
  'Jane Doe\njane@example.com\nExpérience\nDéveloppeuse Python chez Acme 2019 - 2023\nCompétences : Python, SQL, Docker, tests automatisés.';
// Local noon: the age of a listing is a calendar-day difference in the viewer's own time zone.
const NOW = new Date(2026, 10, 2, 12, 0).getTime();
const ALL: Decision[] = ['apply', 'consider', 'research', 'pass'];

const $ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const $$ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T[] => Array.from(root.querySelectorAll<T>(sel));
const texts = (nodes: Element[]): (string | null)[] => nodes.map((n) => n.textContent);

function check(el: HTMLInputElement, on: boolean): void {
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function choose(el: HTMLSelectElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

function L(id: string, title: string, over: Partial<Listing> = {}): Listing {
  return { id, sourceId: 'indeed', title, contract: 'freelance', remote: 'full', description: 'desc', lang: 'fr', ...over };
}
function S(l: Listing, score: number, decision: Decision, reasons: string[] = [], report?: string): ScoredListing {
  const out: ScoredListing = { listing: l, rule: { score, decision, parts: { fit: 3, remote: 3, rate: 3 }, reasons } };
  if (report !== undefined) out.report = report;
  return out;
}

/** Ids with ':' and quotes on purpose. */
const A = S(
  L('a:1', 'Android Senior', { company: 'Acme', sourceId: 'free-work', rate: { min: 490, max: 560, unit: 'day', currency: 'EUR' }, remote: 'partial', onSiteDaysPerWeek: 2, postedAt: '2026-10-30', url: 'https://acme.example/jobs/1' }),
  4.2,
  'apply',
);
const B = S(
  L('b"2', 'Kotlin Lead', { via: 'Winside Technology', rate: { min: 45000, max: 55000, unit: 'year', currency: 'EUR' }, remote: 'full' }),
  3.8,
  'consider',
);
const C = S(L("c'3", 'Dev Java', { remote: 'none' }), 2.0, 'pass', ['search.reason.capNoRemote', 'search.reason.rateUnknown']);
const D = S(
  L('d:4', 'Archi', { sourceId: 'apec', rate: { min: 500, unit: 'day', currency: 'EUR' }, remote: 'unknown', postedAt: '2026-11-02' }),
  3.8,
  'consider',
  ['search.reason.remoteUnknown'],
);
const E = S(L('e:5', 'Zèbre', { remote: 'partial' }), 3.2, 'research');
const FIVE = [C, A, E, B, D]; // not sorted on purpose

function jobsState(listings: ScoredListing[], over: Partial<JobsState> = {}): AppState {
  const j: JobsState = {
    profile: defaultProfile(),
    titlesSuggested: [],
    customSources: [],
    listings,
    selected: [],
    dossiers: {},
    cvText: CV_TEXT,
    engineCheck: 'done',
    titlesReady: true,
    refining: false,
    drafts: { title: '', siteLabel: '', siteUrl: '' },
    offersUi: { decisions: [...ALL], sort: 'score', expanded: [] },
    ...over,
  };
  return { jobs: j } as unknown as AppState;
}

function actions(over: Partial<JobsOffersActions> = {}): JobsOffersActions {
  return {
    hasKey: () => true,
    sourceName: (id) => ({ 'free-work': 'Free-Work', indeed: 'Indeed', apec: 'APEC' })[id] ?? id,
    now: () => NOW,
    reportCost: () => 'REPORT-COST',
    dossierCost: (n) => `DOSSIER-COST-${n}`,
    isPending: () => false,
    reportError: () => undefined,
    generateReport: vi.fn(),
    startDossiers: vi.fn(),
    backToCriteria: vi.fn(),
    newSearch: vi.fn(),
    ...over,
  };
}

let host: HTMLElement | undefined;
function direct(state: AppState, a: JobsOffersActions = actions()) {
  host = document.createElement('div');
  document.body.appendChild(host);
  const view = renderJobsOffers(state, a);
  host.appendChild(view.el);
  return { view, root: host, j: state.jobs!, a };
}
const rowTitles = (root: ParentNode) => $$(root, '#jobs-offers-list > li').map((li) => li.querySelector('label')!.textContent);
const rowBy = (root: ParentNode, title: string): HTMLElement => {
  const li = $$(root, '#jobs-offers-list > li').find((x) => x.querySelector('label')!.textContent === title);
  if (!li) throw new Error(`no row ${title}`);
  return li;
};
const box = (root: ParentNode, title: string) => $<HTMLInputElement>(rowBy(root, title), 'input[type="checkbox"]');

beforeEach(() => {
  setLang('fr');
  window.localStorage.clear();
});
afterEach(() => {
  host?.remove();
  host = undefined;
  current?.app.destroy();
  current?.root.remove();
  current = undefined;
  setSourceLabelResolver(undefined);
});

describe('screen 4: the scored list', () => {
  it('lists by score descending, ties by title; the heading, the honest note and the counts come first', () => {
    const { root } = direct(jobsState(FIVE));
    expect(rowTitles(root)).toEqual(['Android Senior', 'Archi', 'Kotlin Lead', 'Zèbre', 'Dev Java']);
    expect($(root, '#jobs-offers-heading').textContent).toBe('Offres notées');
    expect($(root, '#jobs-offers-note').textContent).toBe(
      'Score estimé par des règles locales à partir de votre CV et de l’annonce : un avis, pas une garantie.',
    );
    expect($(root, '#jobs-offers-summary').textContent).toBe(
      '5 offre(s) · Postuler : 1 · À considérer : 2 · Se renseigner d’abord : 1 · Passer : 1',
    );
    expect($(root, '#jobs-offers-shown').textContent).toBe('5 offre(s) affichée(s) sur 5.');
  });

  it('sorts by rate (day rates, then yearly, then unknown) and by date (recent first, unknown last)', () => {
    const { root } = direct(jobsState(FIVE));
    const sort = $<HTMLSelectElement>(root, '#jobs-offers-sort');
    expect($$<HTMLOptionElement>(sort, 'option').map((o) => [o.value, o.textContent])).toEqual([
      ['score', 'Meilleur score'],
      ['rate', 'Tarif le plus élevé (tarif journalier d’abord)'],
      ['date', 'Plus récentes'],
    ]);
    choose(sort, 'rate');
    expect(rowTitles(root)).toEqual(['Android Senior', 'Archi', 'Kotlin Lead', 'Zèbre', 'Dev Java']);
    choose(sort, 'date');
    expect(rowTitles(root)).toEqual(['Archi', 'Android Senior', 'Kotlin Lead', 'Zèbre', 'Dev Java']);
    choose(sort, 'score');
    expect(rowTitles(root)).toEqual(['Android Senior', 'Archi', 'Kotlin Lead', 'Zèbre', 'Dev Java']);
  });

  it('sortListings: the rate order uses the top of the range and breaks ties by score then title', () => {
    const mk = (id: string, title: string, max: number, score: number) =>
      S(L(id, title, { rate: { min: 100, max, unit: 'day', currency: 'EUR' } }), score, 'consider');
    const list = [mk('1', 'B', 600, 3), mk('2', 'A', 600, 3), mk('3', 'C', 600, 4), mk('4', 'D', 700, 1)];
    expect(sortListings(list, 'rate').map((s) => s.listing.title)).toEqual(['D', 'C', 'A', 'B']);
    expect(sortListings(list, 'score').map((s) => s.listing.title)).toEqual(['C', 'A', 'B', 'D']);
    // the input is not reordered
    expect(list.map((s) => s.listing.title)).toEqual(['B', 'A', 'C', 'D']);
  });

  it('filters by decision (all on by default), keeps the counts, and says so when nothing matches', () => {
    const { root, j } = direct(jobsState(FIVE));
    const boxes = $$<HTMLInputElement>(root, '#jobs-offers-filter input[type="checkbox"]');
    expect(boxes.map((b) => b.labels![0]!.textContent)).toEqual(['Postuler', 'À considérer', 'Se renseigner d’abord', 'Passer']);
    expect(boxes.every((b) => b.checked)).toBe(true);
    check(boxes[0]!, false);
    expect(rowTitles(root)).toEqual(['Archi', 'Kotlin Lead', 'Zèbre', 'Dev Java']);
    expect(j.offersUi.decisions).toEqual(['consider', 'research', 'pass']);
    expect($(root, '#jobs-offers-summary').textContent).toContain('Postuler : 1');
    expect($(root, '#jobs-offers-shown').textContent).toBe('4 offre(s) affichée(s) sur 5.');
    check(boxes[1]!, false);
    expect(rowTitles(root)).toEqual(['Zèbre', 'Dev Java']);
    for (const b of boxes) check(b, false);
    expect(rowTitles(root)).toEqual([]);
    expect($(root, '#jobs-offers-filtered').textContent).toContain('Aucune offre ne correspond au filtre.');
    $<HTMLButtonElement>(root, '#jobs-offers-filter-reset').click();
    expect(rowTitles(root)).toHaveLength(5);
    expect(j.offersUi.decisions).toEqual(ALL);
    expect(root.querySelector('#jobs-offers-filtered')).toBeNull();
    expect(boxes.every((b) => b.checked)).toBe(true);
  });

  it('shows company or via, source, rate, remote and age, exactly (French)', () => {
    const { root } = direct(jobsState(FIVE));
    const meta = (title: string) => $(rowBy(root, title), '.offer__meta').textContent;
    expect(meta('Android Senior')).toBe('Acme · Free-Work · 490-560 €/j · télétravail partiel, 2 j sur site · publiée il y a 3 j');
    expect(meta('Kotlin Lead')).toBe('via Winside Technology · Indeed · 45-55 k€/an · télétravail complet');
    expect(meta('Dev Java')).toBe('Indeed · pas de télétravail');
    expect(meta('Archi')).toBe('APEC · 500 €/j · publiée aujourd’hui');
    expect(meta('Zèbre')).toBe('Indeed · tarif non précisé · télétravail partiel');
  });

  it('shows the same facts in English, with a decimal point', () => {
    setLang('en');
    const { root } = direct(jobsState(FIVE));
    const meta = (title: string) => $(rowBy(root, title), '.offer__meta').textContent;
    expect(meta('Android Senior')).toBe('Acme · Free-Work · 490-560 €/day · partly remote, 2 days on site · posted 3 d ago');
    expect(meta('Kotlin Lead')).toBe('via Winside Technology · Indeed · 45-55 k€/yr · fully remote');
    expect(meta('Dev Java')).toBe('Indeed · no remote work');
    expect(texts($$(root, '.offer__score'))).toEqual(['4.2 / 5', '3.8 / 5', '3.8 / 5', '3.2 / 5', '2.0 / 5']);
    expect($(root, '#jobs-offers-summary').textContent).toBe('5 offer(s) · Apply: 1 · Consider: 2 · Research first: 1 · Pass: 1');
  });

  it('shows the score with a decimal comma in French, the decision pill and the rule reasons', () => {
    const { root } = direct(jobsState(FIVE));
    expect(texts($$(root, '.offer__score'))).toEqual(['4,2 / 5', '3,8 / 5', '3,8 / 5', '3,2 / 5', '2,0 / 5']);
    expect(texts($$(root, '.offer__pill'))).toEqual(['Postuler', 'À considérer', 'À considérer', 'Se renseigner d’abord', 'Passer']);
    expect(texts($$(rowBy(root, 'Dev Java'), '.offer__reasons li'))).toEqual(['Pas de télétravail', 'Tarif non précisé']);
    expect(rowBy(root, 'Android Senior').querySelector('.offer__reasons')).toBeNull();
  });

  it('rate texts: single value, max only, other currency, fractional k€, no usable number', () => {
    const rateOf = (rate: Listing['rate']) => {
      const { root } = direct(jobsState([S(L('r', 'R', { rate, remote: 'full' }), 3, 'research')]));
      const text = $(root, '.offer__meta').textContent!;
      root.remove();
      return text.split(' · ')[1];
    };
    expect(rateOf({ min: 500, max: 500, unit: 'day', currency: 'EUR' })).toBe('500 €/j');
    expect(rateOf({ max: 600, unit: 'day', currency: 'EUR' })).toBe('600 €/j');
    expect(rateOf({ min: 400, max: 500, unit: 'day', currency: 'USD' })).toBe('400-500 USD/j');
    expect(rateOf({ min: 47500, unit: 'year', currency: 'EUR' })).toBe('47,5 k€/an');
    expect(rateOf({ unit: 'day', currency: 'EUR' })).toBe('tarif non précisé');
    expect(rateOf({ min: Number.NaN, max: Number.POSITIVE_INFINITY, unit: 'day', currency: 'EUR' })).toBe('tarif non précisé');
    expect(rateOf(undefined)).toBe('tarif non précisé');
  });

  it('age texts: yesterday, weeks, months; a future or unreadable date shows nothing', () => {
    const ageOf = (postedAt: string) => {
      const { root } = direct(jobsState([S(L('r', 'R', { postedAt }), 3, 'research')]));
      const text = $(root, '.offer__meta').textContent!;
      root.remove();
      return text.split(' · ').slice(2);
    };
    expect(ageOf('2026-11-01')).toEqual(['télétravail complet', 'publiée hier']);
    expect(ageOf('2026-10-19')).toEqual(['télétravail complet', 'publiée il y a 2 sem.']);
    expect(ageOf('2026-09-02')).toEqual(['télétravail complet', 'publiée il y a 2 mois']);
    expect(ageOf('2027-01-01')).toEqual(['télétravail complet']);
    expect(ageOf('bientôt')).toEqual(['télétravail complet']);
  });

  it('is accessible: every checkbox is labelled by its title, regions are wired, ids are unique', () => {
    const { root } = direct(jobsState(FIVE));
    const boxes = $$<HTMLInputElement>(root, '#jobs-offers-list input[type="checkbox"]');
    expect(boxes.map((b) => b.labels![0]!.textContent)).toEqual(rowTitles(root));
    const ids = $$(root, '[id]').map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const li of $$(root, '#jobs-offers-list > li')) {
      const toggle = $<HTMLButtonElement>(li, '.offer__toggle');
      const region = document.getElementById(toggle.getAttribute('aria-controls')!)!;
      expect(li.contains(region)).toBe(true);
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(region.hidden).toBe(true);
    }
    expect(root.querySelector('#jobs-offers-list')!.tagName).toBe('UL');
  });

  it('focus goes to the heading when the app shows the screen', () => {
    const { view } = direct(jobsState(FIVE));
    expect(view.heading.id).toBe('jobs-offers-heading');
    expect(view.heading.tagName).toBe('H1');
  });
});

describe('screen 5: the choice, in the same view', () => {
  it('nothing is preselected; ticking stores the ids (with ":" and quotes) and the live region says how many', () => {
    const { root, j } = direct(jobsState(FIVE));
    expect(j.selected).toEqual([]);
    const live = $(root, '#jobs-offers-selected');
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.textContent).toBe('0 offre(s) cochée(s)');
    check(box(root, 'Android Senior'), true);
    check(box(root, "Dev Java"), true);
    check(box(root, 'Kotlin Lead'), true);
    expect(j.selected).toEqual(['a:1', "c'3", 'b"2']);
    expect(live.textContent).toBe('3 offre(s) cochée(s)');
    check(box(root, "Dev Java"), false);
    expect(j.selected).toEqual(['a:1', 'b"2']);
    expect(live.textContent).toBe('2 offre(s) cochée(s)');
  });

  it('the selection survives a new sort or filter, and a rebuild from the same state', () => {
    const state = jobsState(FIVE);
    const { root } = direct(state);
    check(box(root, 'Archi'), true);
    choose($<HTMLSelectElement>(root, '#jobs-offers-sort'), 'date');
    expect(box(root, 'Archi').checked).toBe(true);
    check($$<HTMLInputElement>(root, '#jobs-offers-filter input')[1]!, false); // hides "consider"
    expect($(root, '#jobs-offers-selected').textContent).toBe('1 offre(s) cochée(s)');
    expect($(root, '#jobs-offers-hidden').textContent).toBe('1 cochée(s) masquée(s) par le filtre.');
    root.remove();
    const again = direct(state);
    expect(again.root.querySelector('#jobs-offers-hidden')).not.toBeNull();
    expect($(again.root, '#jobs-offers-selected').textContent).toBe('1 offre(s) cochée(s)');
    expect($<HTMLSelectElement>(again.root, '#jobs-offers-sort').value).toBe('date');
  });

  it('the action bar: disabled with nothing ticked (and says what to do), enabled with a key and a choice', () => {
    const { root, a } = direct(jobsState(FIVE));
    const go = $<HTMLButtonElement>(root, '#jobs-offers-prepare');
    expect(go.textContent).toBe('Préparer les dossiers des offres cochées (0)');
    expect(go.disabled).toBe(true);
    expect($(root, '#jobs-offers-hint').textContent).toBe('Cochez au moins une offre pour préparer les dossiers.');
    check(box(root, 'Archi'), true);
    expect(go.textContent).toBe('Préparer les dossiers des offres cochées (1)');
    expect(go.disabled).toBe(false);
    expect($(root, '#jobs-offers-hint').textContent).toBe('DOSSIER-COST-1');
    check(box(root, 'Zèbre'), true);
    expect($(root, '#jobs-offers-hint').textContent).toBe('DOSSIER-COST-2');
    go.click();
    expect(a.startDossiers).toHaveBeenCalledTimes(1);
  });

  it('without a key: disabled even with offers ticked, with the reason, and no cost', () => {
    const { root, a } = direct(jobsState(FIVE), actions({ hasKey: () => false }));
    check(box(root, 'Archi'), true);
    const go = $<HTMLButtonElement>(root, '#jobs-offers-prepare');
    expect(go.disabled).toBe(true);
    expect($(root, '#jobs-offers-hint').textContent).toBe('Clé requise pour préparer les dossiers');
    expect(go.getAttribute('aria-describedby')).toBe('jobs-offers-hint');
    go.disabled = false;
    go.click();
    expect(a.startDossiers).not.toHaveBeenCalled();
  });

  it('the calm note appears exactly when a ticked offer scores below 4.0, and never blocks', () => {
    const edge = S(L('x:4.0', 'Quatre'), 4.0, 'apply');
    const low = S(L('x:3.9', 'Presque'), 3.9, 'consider');
    const { root } = direct(jobsState([edge, low]));
    const note = () => root.querySelector('#jobs-offers-lowscore');
    expect(note()).toBeNull();
    check(box(root, 'Quatre'), true);
    expect(note()).toBeNull();
    check(box(root, 'Presque'), true);
    expect(note()!.textContent).toBe('Une offre sous 4,0 est peu recommandée ; le choix reste le vôtre.');
    expect($<HTMLButtonElement>(root, '#jobs-offers-prepare').disabled).toBe(false);
    check(box(root, 'Presque'), false);
    expect(note()).toBeNull();
  });

  it('the note reads "4.0" in English', () => {
    setLang('en');
    const { root } = direct(jobsState([S(L('x', 'Low'), 2.5, 'pass')]));
    check(box(root, 'Low'), true);
    expect($(root, '#jobs-offers-lowscore').textContent).toBe('An offer below 4.0 is not recommended; the choice is yours.');
  });

  it('has Back to the criteria and New search buttons', () => {
    const { root, a } = direct(jobsState(FIVE));
    const back = $<HTMLButtonElement>(root, '#jobs-offers-criteria');
    const fresh = $<HTMLButtonElement>(root, '#jobs-offers-back');
    expect([back.textContent, fresh.textContent]).toEqual(['Retour aux critères', 'Nouvelle recherche']);
    back.click();
    fresh.click();
    expect(a.backToCriteria).toHaveBeenCalledTimes(1);
    expect(a.newSearch).toHaveBeenCalledTimes(1);
  });

  it('the action bar is a sticky bar of its own class', () => {
    const { root } = direct(jobsState(FIVE));
    expect($(root, '#jobs-offers-bar').classList.contains('offers-bar')).toBe(true);
    const css = readFileSync(resolve(__dirname, '../../src/ui/styles.css'), 'utf8');
    expect(css).toMatch(/\.offers-bar\s*\{[^}]*position:\s*sticky[^}]*bottom:\s*0/);
  });
});

describe('review fixes: order, dates, pills, duplicates', () => {
  it('ties on the score are broken by title in code-unit order (the orchestrator order), accents included', () => {
    const list = [S(L('1', 'Écrivain'), 3, 'research'), S(L('2', 'Zèbre'), 3, 'research'), S(L('3', 'Zebra'), 3, 'research')];
    expect(sortListings(list, 'score').map((s) => s.listing.title)).toEqual(['Zebra', 'Zèbre', 'Écrivain']);
    const { root } = direct(jobsState(list));
    expect(rowTitles(root)).toEqual(['Zebra', 'Zèbre', 'Écrivain']);
  });

  it('"today" and "yesterday" follow the local calendar day, also just after midnight', () => {
    const at = (now: number, postedAt: string) => {
      const { root } = direct(jobsState([S(L('r', 'R', { postedAt }), 3, 'research')]), actions({ now: () => now }));
      const text = $(root, '.offer__meta').textContent!;
      root.remove();
      return text.split(' · ').slice(2);
    };
    const afterMidnight = new Date(2026, 10, 2, 0, 30).getTime();
    const beforeMidnight = new Date(2026, 10, 1, 23, 30).getTime();
    expect(at(afterMidnight, '2026-11-02')).toEqual(['télétravail complet', 'publiée aujourd’hui']);
    expect(at(afterMidnight, '2026-11-01')).toEqual(['télétravail complet', 'publiée hier']);
    expect(at(beforeMidnight, '2026-11-01')).toEqual(['télétravail complet', 'publiée aujourd’hui']);
    expect(at(beforeMidnight, '2026-11-02')).toEqual(['télétravail complet']); // tomorrow: shown as nothing
    // an instant: 23:50 local the day before is "yesterday" at 00:30, whatever the zone
    expect(at(afterMidnight, new Date(2026, 10, 1, 23, 50).toISOString())).toEqual(['télétravail complet', 'publiée hier']);
    expect(at(afterMidnight, new Date(2026, 10, 2, 0, 5).toISOString())).toEqual(['télétravail complet', 'publiée aujourd’hui']);
  });

  it('"Se renseigner d’abord" and "À considérer" are styled differently, with tokens that are contrast-checked', () => {
    const { root } = direct(jobsState([A, B, E]));
    const cls = (title: string) => $(rowBy(root, title), '.offer__pill').className;
    expect(cls('Kotlin Lead')).toContain('pill--consider');
    expect(cls('Zèbre')).toContain('pill--research');
    expect(cls('Kotlin Lead')).not.toBe(cls('Zèbre'));
    expect(cls('Android Senior')).toContain('pill--apply');
    const css = readFileSync(resolve(__dirname, '../../src/ui/styles.css'), 'utf8');
    expect(css).toMatch(/\.pill--research\s*\{[^}]*var\(--ui-warn-bg\)[^}]*var\(--ui-warn-ink\)/);
    expect(css).toMatch(/\.pill\s*\{[^}]*var\(--ui-chip-bg\)[^}]*var\(--ui-chip-ink\)/);
    const contrast = readFileSync(resolve(__dirname, 'contrast.test.ts'), 'utf8');
    expect(contrast).toContain("['ui-warn-ink', 'ui-warn-bg'");
    expect(contrast).toContain("['ui-chip-ink', 'ui-chip-bg'");
  });

  it('an unknown rate or remote said by a rule reason is shown once, in the reasons', () => {
    const rateReason = S(L('x1', 'Sans tarif', { remote: 'full' }), 3, 'research', ['search.reason.rateUnknown']);
    const remoteReason = S(L('x2', 'Sans remote', { remote: 'unknown', rate: { min: 500, unit: 'day', currency: 'EUR' } }), 3, 'research', ['search.reason.remoteUnknown']);
    const noReason = S(L('x3', 'Sans raison', { remote: 'full' }), 3, 'research');
    const { root } = direct(jobsState([rateReason, remoteReason, noReason]));
    const count = (title: string, re: RegExp) => (rowBy(root, title).textContent!.match(re) ?? []).length;
    expect(count('Sans tarif', /tarif non précisé/gi)).toBe(1);
    expect(count('Sans remote', /télétravail non précisé/gi)).toBe(1);
    expect($(rowBy(root, 'Sans tarif'), '.offer__reasons').textContent).toBe('Tarif non précisé');
    expect($(rowBy(root, 'Sans raison'), '.offer__meta').textContent).toBe('Indeed · tarif non précisé · télétravail complet');
  });

  it('the report region keeps the keyboard focus through pending, error and success', () => {
    const open = { offersUi: { decisions: [...ALL], sort: 'score' as const, expanded: ['a:1'] } };
    const state = jobsState([structuredClone(A)], open);
    let pending = false;
    let error: 'network' | undefined;
    const holder: { view?: ReturnType<typeof renderJobsOffers> } = {};
    const a = actions({
      isPending: () => pending,
      reportError: () => error,
      generateReport: () => {
        pending = true;
        error = undefined;
        holder.view!.refreshReport('a:1');
      },
    });
    const { root, view } = direct(state, a);
    holder.view = view;
    const region = $(root, '.offer__report');
    expect(region.getAttribute('tabindex')).toBe('-1');
    $<HTMLButtonElement>(region, 'button').focus();
    $<HTMLButtonElement>(region, 'button').click();
    // pending: the button is disabled, the region holds the focus
    expect($<HTMLButtonElement>(region, 'button').disabled).toBe(true);
    expect(document.activeElement).toBe(region);
    // error: the new Generate button gets it back
    pending = false;
    error = 'network';
    view.refreshReport('a:1');
    expect(document.activeElement).toBe($(region, 'button'));
    expect($<HTMLButtonElement>(region, 'button').disabled).toBe(false);
    // second try, then success: the report is in the region, which holds the focus
    $<HTMLButtonElement>(region, 'button').click();
    expect(document.activeElement).toBe(region);
    pending = false;
    state.jobs!.listings[0]!.report = '## A. Résumé\n\ntexte';
    view.refreshReport('a:1');
    expect(region.querySelector('h2')!.textContent).toBe('A. Résumé');
    expect(document.activeElement).toBe(region);
  });

  it('a report that arrives while the Generate button has the focus leaves the focus on the report', () => {
    const open = { offersUi: { decisions: [...ALL], sort: 'score' as const, expanded: ['a:1'] } };
    const state = jobsState([structuredClone(A)], open);
    const { root, view } = direct(state);
    const region = $(root, '.offer__report');
    $<HTMLButtonElement>(region, 'button').focus();
    expect(region.contains(document.activeElement)).toBe(true);
    state.jobs!.listings[0]!.report = '## A. Résumé\n\ntexte';
    view.refreshReport('a:1');
    expect(region.querySelector('button')).toBeNull();
    expect(document.activeElement).toBe(region);
  });

  it('a refresh does not steal the focus from elsewhere', () => {
    const open = { offersUi: { decisions: [...ALL], sort: 'score' as const, expanded: ['a:1', 'b"2'] } };
    const { root, view } = direct(jobsState([A, B], open));
    const other = box(root, 'Kotlin Lead');
    other.focus();
    view.refreshReport('a:1');
    expect(document.activeElement).toBe(other);
  });
});

describe('links, hostile text, reports (renderer level)', () => {
  it('shows the listing address only when it is https, as a link that opens in a new tab safely', () => {
    const urls = ['https://ok.example/a', 'http://plain.example/a', 'javascript:alert(1)', 'ftp://x.example/f', '//proto.example', 'data:text/html,<b>', ''];
    const list = urls.map((url, i) => S(L(`u${i}`, `T${i}`, { url }), 3 - i * 0.1, 'research'));
    const { root } = direct(jobsState(list));
    const anchors = $$<HTMLAnchorElement>(root, '#jobs-offers-list a');
    expect(anchors).toHaveLength(1);
    const a = anchors[0]!;
    expect([a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')]).toEqual(['https://ok.example/a', '_blank', 'noopener noreferrer']);
    expect(a.textContent).toBe('Ouvrir l’annonce');
    expect(a.getAttribute('aria-label')).toBe('Ouvrir l’annonce T0 (nouvel onglet)');
  });

  it('a hostile title or company is text, never markup', () => {
    const bad = '<img src=x onerror=alert(1)>';
    const { root } = direct(jobsState([S(L('h', bad, { company: '<script>alert(2)</script>', via: '<b>v</b>' }), 3, 'research', ['<i>reason</i>'])]));
    expect(document.querySelectorAll('img, script, b, i')).toHaveLength(0);
    expect(rowTitles(root)).toEqual([bad]);
    expect($(root, '.offer__meta').textContent).toContain('<script>alert(2)</script> · via <b>v</b>');
  });

  it('the report toggle flips aria-expanded and reveals the region; the choice survives a rebuild', () => {
    const state = jobsState([A], {});
    const { root, j } = direct(state);
    const li = rowBy(root, 'Android Senior');
    const toggle = $<HTMLButtonElement>(li, '.offer__toggle');
    const region = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(toggle.textContent).toBe('Voir le rapport');
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.textContent).toBe('Masquer le rapport');
    expect(region.hidden).toBe(false);
    expect(j.offersUi.expanded).toEqual(['a:1']);
    toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(region.hidden).toBe(true);
    expect(j.offersUi.expanded).toEqual([]);
    toggle.click();
    root.remove();
    const again = direct(state);
    expect($(again.root, '.offer__toggle').getAttribute('aria-expanded')).toBe('true');
  });

  it('renders the stored report through the safe Markdown renderer', () => {
    const report = '## A. Résumé\n\nTexte <script>alert(1)</script> et [x](javascript:alert(1)) et <img src=x onerror=alert(3)>\n\n## B. Tableau\n\n- point';
    const { root } = direct(jobsState([S(L('r', 'Avec rapport'), 3, 'research', [], report)], { offersUi: { decisions: [...ALL], sort: 'score', expanded: ['r'] } }));
    const region = $(root, '.offer__report');
    expect(texts($$(region, 'h2'))).toEqual(['A. Résumé', 'B. Tableau']);
    expect(region.querySelector('.md')).not.toBeNull();
    expect(document.querySelectorAll('script, img')).toHaveLength(0);
    expect($$(region, 'a')).toHaveLength(0);
    expect(region.innerHTML).not.toMatch(/href=["']?javascript/i);
    expect(region.textContent).toContain('<script>alert(1)</script>');
    expect(region.querySelector('button')).toBeNull(); // nothing left to generate
  });

  it('without a report: a key shows the button and its cost, no key shows the one line and nothing else', () => {
    const open = { offersUi: { decisions: [...ALL], sort: 'score' as const, expanded: ['a:1'] } };
    const withKey = direct(jobsState([A], open));
    const region = $(withKey.root, '.offer__report');
    const gen = $<HTMLButtonElement>(region, 'button');
    expect(gen.textContent).toBe('Générer le rapport');
    expect($(region, '.offer__report-cost').textContent).toBe('REPORT-COST');
    expect(gen.getAttribute('aria-describedby')).toBe($(region, '.offer__report-cost').id);
    gen.click();
    expect(withKey.a.generateReport).toHaveBeenCalledWith('a:1');
    withKey.root.remove();

    const noKey = direct(jobsState([A], open), actions({ hasKey: () => false }));
    const r2 = $(noKey.root, '.offer__report');
    expect(r2.textContent).toBe('Clé requise pour le rapport complet');
    expect(r2.querySelector('button')).toBeNull();
  });

  it('pending: the button is disabled and the region is busy; an error shows the localized kind only', () => {
    const open = { offersUi: { decisions: [...ALL], sort: 'score' as const, expanded: ['a:1'] } };
    const { root } = direct(jobsState([A], open), actions({ isPending: () => true }));
    const region = $(root, '.offer__report');
    expect(region.getAttribute('aria-busy')).toBe('true');
    expect($<HTMLButtonElement>(region, 'button').disabled).toBe(true);
    expect(region.textContent).toContain('Rédaction du rapport…');
    root.remove();

    const failed = direct(jobsState([A], open), actions({ reportError: () => 'no_credit' }));
    const r2 = $(failed.root, '.offer__report');
    expect($(r2, '.offer__report-error').textContent).toBe('Crédit épuisé sur ce compte Anthropic.');
    expect($(r2, '.offer__report-error').getAttribute('role')).toBe('alert');
    expect($<HTMLButtonElement>(r2, 'button').disabled).toBe(false);
    expect(r2.getAttribute('aria-busy')).not.toBe('true');
  });

  it('refreshReport redraws one row only', () => {
    const open = { offersUi: { decisions: [...ALL], sort: 'score' as const, expanded: ['a:1', 'b"2'] } };
    let pending = false;
    const state = jobsState([A, B], open);
    const { root, view } = direct(state, actions({ isPending: (id) => pending && id === 'a:1' }));
    const regionB = rowBy(root, 'Kotlin Lead').querySelector('.offer__report')!;
    pending = true;
    view.refreshReport('a:1');
    expect(rowBy(root, 'Android Senior').querySelector('.offer__report')!.getAttribute('aria-busy')).toBe('true');
    expect(rowBy(root, 'Kotlin Lead').querySelector('.offer__report')).toBe(regionB);
    view.refreshReport('unknown:id');
  });
});

describe('empty states', () => {
  it('no listing at all: the reasons of the search, in the honest wording, and the way back', () => {
    const result: SearchResult = {
      listings: [],
      sourceErrors: [
        { sourceId: 'indeed', reason: 'blocked' },
        { sourceId: 'apec', reason: 'changed' },
      ],
      pasteSkipped: ['comet'],
      reportErrors: [],
    };
    const { root, a } = direct(jobsState([], { searchResult: result }));
    expect($(root, '#jobs-offers-empty').textContent).toContain('Aucune offre à afficher.');
    expect(texts($$(root, '#jobs-offers-empty-reasons li'))).toEqual([
      'Indeed : accès refusé par le site',
      'APEC : aucune annonce reconnue (aucun résultat ou page modifiée)',
    ]);
    expect($(root, '#jobs-offers-empty-skipped').textContent).toBe('Sources passées, rien n’a été lu : comet');
    expect(root.textContent).not.toMatch(/0 résultat/);
    expect(root.querySelector('#jobs-offers-list')).toBeNull();
    expect(root.querySelector('#jobs-offers-prepare')).toBeNull();
    $<HTMLButtonElement>(root, '#jobs-offers-criteria').click();
    $<HTMLButtonElement>(root, '#jobs-offers-back').click();
    expect(a.backToCriteria).toHaveBeenCalledTimes(1);
    expect(a.newSearch).toHaveBeenCalledTimes(1);
  });

  it('no listing and no recorded reason: a plain sentence, never "0 résultat"', () => {
    const { root } = direct(jobsState([]));
    expect($(root, '#jobs-offers-empty').textContent).toBe('Aucune offre à afficher.Aucune offre n’a été retenue par cette recherche.');
    expect(root.querySelector('#jobs-offers-empty-reasons')).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// The whole app

interface Harness {
  root: HTMLElement;
  buildReport: ReturnType<typeof vi.fn>;
  startDossiers?: never;
  client: AiClient;
  app: { destroy(): void };
}
let current: Harness | undefined;

interface Pending {
  signal: AbortSignal | undefined;
  resolve(v: string): void;
  reject(e: unknown): void;
}

function mountApp(opts: { listings?: ScoredListing[]; key?: string; report?: (p: Pending, args: unknown[]) => void } = {}) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const pendings: Pending[] = [];
  const buildReport = vi.fn((...args: unknown[]) => {
    return new Promise<string>((resolve, reject) => {
      const p: Pending = { signal: args[6] as AbortSignal | undefined, resolve, reject };
      pendings.push(p);
      opts.report?.(p, args);
    });
  });
  const client: AiClient = {
    complete: vi.fn(async () => '{}'),
    probe: vi.fn(async () => {}),
    estimateCostEur: (chars: number, out: number) => (chars / 3.5 + out * 5) / 1e6,
  };
  // A copy: a stored report is written onto the listing objects, the fixtures must stay clean.
  const result: SearchResult = { listings: structuredClone(opts.listings ?? FIVE), sourceErrors: [], pasteSkipped: [], reportErrors: [] };
  const deps: Partial<AppDeps> = {
    createClient: vi.fn(() => client),
    runPipeline: vi.fn() as unknown as AppDeps['runPipeline'],
    extractDocument: async () => ({ text: CV_TEXT, pages: 1, hasText: true }),
    mountScene: vi.fn(() => ({ handle: vi.fn(), destroy: vi.fn() })),
    loadModelFile: vi.fn(async () => []),
    exportPdf: vi.fn(),
    confirm: vi.fn(() => false),
    storage: () => window.localStorage,
    runSearch: vi.fn(async () => result) as unknown as AppDeps['runSearch'],
    detectEngine: vi.fn(async () => undefined),
    runEngineSearch: vi.fn(async () => 'done' as const) as unknown as AppDeps['runEngineSearch'],
    mountSearchScene: vi.fn(() => ({ handle: vi.fn(), destroy: vi.fn() })),
    buildReport: buildReport as unknown as AppDeps['buildReport'],
    now: () => NOW,
  };
  const app = createApp(root, deps);
  current = { root, buildReport, client, app };
  return { root, buildReport, pendings, client, app };
}

async function toOffers(h: ReturnType<typeof mountApp>, key = ''): Promise<void> {
  $<HTMLButtonElement>(h.root, '#tab-jobs').click();
  await flush();
  const cv = $<HTMLTextAreaElement>(h.root, '#jcv-text');
  cv.value = CV_TEXT;
  cv.dispatchEvent(new Event('input', { bubbles: true }));
  if (key) {
    const k = $<HTMLInputElement>(h.root, '#api-key');
    k.value = key;
    k.dispatchEvent(new Event('input', { bubbles: true }));
  }
  $<HTMLButtonElement>(h.root, '#jobs-continue').click();
  await flush();
  $<HTMLButtonElement>(h.root, '#jobs-launch').click();
  await flush();
  $<HTMLButtonElement>(h.root, '#jobs-see-offers').click();
}

function openReport(root: ParentNode, title: string): HTMLElement {
  const li = rowBy(root, title);
  $<HTMLButtonElement>(li, '.offer__toggle').click();
  return $(li, '.offer__report');
}

describe('in the app: arriving, keys, dossiers', () => {
  it('arrives on the heading, with nothing ticked', async () => {
    const h = mountApp();
    await toOffers(h);
    expect(document.activeElement).toBe($(h.root, '#jobs-offers-heading'));
    expect(rowTitles(h.root)).toEqual(['Android Senior', 'Archi', 'Kotlin Lead', 'Zèbre', 'Dev Java']);
    expect($$<HTMLInputElement>(h.root, '#jobs-offers-list input[type="checkbox"]').filter((b) => b.checked)).toHaveLength(0);
  });

  it('with a key: the dossier cost is shown and grows with the choice', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    check(box(h.root, 'Archi'), true);
    const range = (n: number) => estimateDossierCostRangeEur(h.client, n, CV_TEXT.length);
    const line = (n: number) =>
      `Coût estimé : environ ~${formatEur(range(n).typical, 'fr')}, jusqu’à ${formatEur(range(n).max, 'fr')} au maximum pour ${n} dossier(s) (CV adapté et lettre), facturé sur votre compte Anthropic.`;
    expect($(h.root, '#jobs-offers-hint').textContent).toBe(line(1));
    check(box(h.root, 'Zèbre'), true);
    expect($(h.root, '#jobs-offers-hint').textContent).toBe(line(2));
    expect(range(2).max).toBeGreaterThan(range(1).max);
    expect(range(1).max).toBeGreaterThan(range(1).typical);
  });

  it('without a key the bar says so and the button stays disabled', async () => {
    const h = mountApp();
    await toOffers(h);
    check(box(h.root, 'Archi'), true);
    expect($<HTMLButtonElement>(h.root, '#jobs-offers-prepare').disabled).toBe(true);
    expect($(h.root, '#jobs-offers-hint').textContent).toBe('Clé requise pour préparer les dossiers');
  });

  it('"Préparer" sets up exactly the ticked offers (nothing generated yet) and shows the dossiers screen', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    check(box(h.root, 'Android Senior'), true);
    check(box(h.root, "Dev Java"), true);
    $<HTMLButtonElement>(h.root, '#jobs-offers-prepare').click();
    expect(h.root.querySelector('#jobs-offers-heading')).toBeNull();
    expect(document.activeElement).toBe($(h.root, '#jobs-dossiers-heading'));
    const items = $$(h.root, 'section.dossier');
    // In the order of the listings (the fixture is deliberately not sorted).
    expect(items.map((s) => [s.dataset.listingId, s.querySelector('h2')!.textContent])).toEqual([
      ["c'3", 'Dev Java'],
      ['a:1', 'Android Senior'],
    ]);
    expect(items.every((s) => s.querySelector<HTMLButtonElement>('.dossier__prepare')!.disabled === false)).toBe(true);
    $<HTMLButtonElement>(h.root, '#jobs-dossiers-back').click();
    expect(rowTitles(h.root)).toHaveLength(5);
    expect(box(h.root, 'Android Senior').checked).toBe(true);
    expect(box(h.root, 'Archi').checked).toBe(false);
  });

  it('a new choice after coming back adds the new offers and drops the unticked ones', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    check(box(h.root, 'Android Senior'), true);
    $<HTMLButtonElement>(h.root, '#jobs-offers-prepare').click();
    $<HTMLButtonElement>(h.root, '#jobs-dossiers-back').click();
    check(box(h.root, 'Android Senior'), false);
    check(box(h.root, 'Zèbre'), true);
    $<HTMLButtonElement>(h.root, '#jobs-offers-prepare').click();
    expect($$(h.root, 'section.dossier').map((s) => s.dataset.listingId)).toEqual(['e:5']);
  });

  it('switching language keeps the choice, the sort and the open reports', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    check(box(h.root, 'Archi'), true);
    choose($<HTMLSelectElement>(h.root, '#jobs-offers-sort'), 'date');
    openReport(h.root, 'Zèbre');
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($(h.root, '#jobs-offers-selected').textContent).toBe('1 offer(s) selected');
    expect(box(h.root, 'Archi').checked).toBe(true);
    expect($<HTMLSelectElement>(h.root, '#jobs-offers-sort').value).toBe('date');
    expect(rowTitles(h.root)[0]).toBe('Archi');
    expect($(rowBy(h.root, 'Zèbre'), '.offer__toggle').getAttribute('aria-expanded')).toBe('true');
    expect($(h.root, '#jobs-offers-prepare').textContent).toBe('Prepare the dossiers of the selected offers (1)');
    expect($(h.root, '#jobs-offers-heading').textContent).not.toBe('Offres notées');
  });

  it('shows the source labels of the catalogue, and of an unknown id as plain text', async () => {
    const odd = S(L('o', 'Odd', { sourceId: '<b>mystery</b>' }), 3, 'research');
    const h = mountApp({ listings: [A, odd] });
    await toOffers(h);
    expect($(rowBy(h.root, 'Android Senior'), '.offer__meta').textContent).toContain('Free-Work');
    expect($(rowBy(h.root, 'Odd'), '.offer__meta').textContent).toContain('<b>mystery</b>');
    expect(document.querySelectorAll('b')).toHaveLength(0);
  });
});

describe('in the app: the on-demand report', () => {
  const REPORT = '## A. Résumé du rôle\n\nUn texte.\n\n## B. Correspondance\n\n- ligne';

  it('offers it only with a key, shows the cost of one report, and calls buildReport with the right arguments', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    const region = openReport(h.root, 'Android Senior');
    const r = estimateReportCostEur(h.client, CV_TEXT.length);
    expect(r.max).toBeGreaterThan(r.typical);
    expect($(region, '.offer__report-cost').textContent).toBe(
      `Coût estimé : environ ~${formatEur(r.typical, 'fr')}, jusqu’à ${formatEur(r.max, 'fr')} au maximum pour ce rapport.`,
    );
    expect($(region, '.offer__report-cost').textContent).not.toMatch(/appel/);
    $<HTMLButtonElement>(region, 'button').click();
    expect(h.buildReport).toHaveBeenCalledTimes(1);
    const args = h.buildReport.mock.calls[0]!;
    expect(args[0]).toBe(h.client);
    expect(args[1]).toBe(CV_TEXT);
    expect((args[2] as Listing).id).toBe('a:1');
    expect(args[3]).toEqual(A.rule);
    expect((args[4] as { titles: string[] }).titles.length).toBeGreaterThan(0);
    expect(args[5]).toBe('fr');
    expect(args[6]).toBeInstanceOf(AbortSignal);
  });

  it('without a key: the one line, no button, no call', async () => {
    const h = mountApp();
    await toOffers(h);
    const region = openReport(h.root, 'Android Senior');
    expect(region.textContent).toBe('Clé requise pour le rapport complet');
    expect(region.querySelector('button')).toBeNull();
    expect(h.buildReport).not.toHaveBeenCalled();
  });

  it('pending state, a second click does nothing, then the report is rendered and kept (state and storage)', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    const region = openReport(h.root, 'Android Senior');
    $<HTMLButtonElement>(region, 'button').click();
    const btn = $<HTMLButtonElement>(region, 'button');
    expect(btn.disabled).toBe(true);
    expect(region.getAttribute('aria-busy')).toBe('true');
    btn.disabled = false; // even if it were clickable, the app refuses a second request for the same offer
    btn.click();
    expect(h.buildReport).toHaveBeenCalledTimes(1);
    // another row can generate at the same time
    const other = openReport(h.root, 'Archi');
    $<HTMLButtonElement>(other, 'button').click();
    expect(h.buildReport).toHaveBeenCalledTimes(2);

    h.pendings[0]!.resolve(REPORT);
    await flush();
    const shown = $(rowBy(h.root, 'Android Senior'), '.offer__report');
    expect(texts($$(shown, 'h2'))).toEqual(['A. Résumé du rôle', 'B. Correspondance']);
    expect(shown.getAttribute('aria-busy')).not.toBe('true');
    expect(shown.querySelector('button')).toBeNull();
    // the other row is still pending
    expect($(rowBy(h.root, 'Archi'), '.offer__report').getAttribute('aria-busy')).toBe('true');
    // kept in the saved search
    const runs = JSON.parse(window.localStorage.getItem(RUNS_KEY)!) as { listings: ScoredListing[] }[];
    expect(runs).toHaveLength(1);
    expect(runs[0]!.listings.find((s) => s.listing.id === 'a:1')!.report).toBe(REPORT);
    expect(runs[0]!.listings.find((s) => s.listing.id === 'd:4')!.report).toBeUndefined();
  });

  it('a report that is already stored is shown without any call', async () => {
    const withReport = S(L('r:1', 'Déjà fait'), 4, 'apply', [], REPORT);
    const h = mountApp({ listings: [withReport] });
    await toOffers(h, 'sk-test');
    const region = openReport(h.root, 'Déjà fait');
    expect(texts($$(region, 'h2'))).toEqual(['A. Résumé du rôle', 'B. Correspondance']);
    expect(h.buildReport).not.toHaveBeenCalled();
  });

  it('every error kind gets its localized sentence, never the server text; the button is back for a retry', async () => {
    const kinds = ['invalid_key', 'no_credit', 'rate_limit', 'network', 'bad_response', 'truncated', 'overloaded', 'timeout'] as const;
    const h = mountApp();
    await toOffers(h, 'sk-test');
    openReport(h.root, 'Android Senior');
    for (const [i, kind] of kinds.entries()) {
      $<HTMLButtonElement>($(h.root, '.offer__report'), 'button').click();
      h.pendings[i]!.reject(new AiError(kind, 'sk-ant-SECRET server said no'));
      await flush();
      const now = $(rowBy(h.root, 'Android Senior'), '.offer__report');
      expect($(now, '.offer__report-error').textContent).toBe(fr[`ui.key.error.${kind}` as keyof typeof fr]);
      expect(now.textContent).not.toContain('SECRET');
      expect($<HTMLButtonElement>(now, 'button').disabled).toBe(false);
    }
    // an error that is not an AiError is "unexpected answer", not its message
    $<HTMLButtonElement>($(h.root, '.offer__report'), 'button').click();
    h.pendings[kinds.length]!.reject(new Error('internal path /secret'));
    await flush();
    expect($(h.root, '.offer__report-error').textContent).toBe(fr['ui.key.error.bad_response']);
    expect(h.root.textContent).not.toContain('/secret');
  });

  it('a retry clears the previous error', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    openReport(h.root, 'Android Senior');
    $<HTMLButtonElement>($(h.root, '.offer__report'), 'button').click();
    h.pendings[0]!.reject(new AiError('network', 'x'));
    await flush();
    $<HTMLButtonElement>($(h.root, '.offer__report'), 'button').click();
    expect(h.root.querySelector('.offer__report-error')).toBeNull();
    expect(h.buildReport).toHaveBeenCalledTimes(2);
  });

  it('leaving the screen aborts the pending request, and its late answer changes nothing', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    const region = openReport(h.root, 'Android Senior');
    $<HTMLButtonElement>(region, 'button').click();
    const p = h.pendings[0]!;
    expect(p.signal!.aborted).toBe(false);
    $<HTMLButtonElement>(h.root, '#jobs-offers-criteria').click();
    expect(p.signal!.aborted).toBe(true);
    p.resolve(REPORT);
    await flush();
    $<HTMLButtonElement>(h.root, '#jobs-launch').click(); // new search, fresh listings
    await flush();
    $<HTMLButtonElement>(h.root, '#jobs-see-offers').click();
    expect(rowBy(h.root, 'Android Senior').querySelector<HTMLElement>('.offer__report')!.hidden).toBe(true);
    const runs = JSON.parse(window.localStorage.getItem(RUNS_KEY)!) as { listings: ScoredListing[] }[];
    expect(runs.every((r) => r.listings.every((s) => s.report === undefined))).toBe(true);
  });

  it('opening the history, "Préparer", and Nouvelle recherche also abort it', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    openReport(h.root, 'Android Senior');
    $<HTMLButtonElement>($(h.root, '.offer__report'), 'button').click();
    $<HTMLButtonElement>(h.root, '#history-link').click();
    expect(h.pendings[0]!.signal!.aborted).toBe(true);
    $<HTMLButtonElement>(h.root, '#history-back').click();
    openReport(h.root, 'Archi');
    $<HTMLButtonElement>($(rowBy(h.root, 'Archi'), '.offer__report'), 'button').click();
    $<HTMLButtonElement>(h.root, '#jobs-offers-back').click();
    expect(h.pendings[1]!.signal!.aborted).toBe(true);
    expect(h.root.querySelector('#jcv-text')).not.toBeNull();
  });

  it('switching language keeps the request alive and still pending in the rebuilt view', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    openReport(h.root, 'Android Senior');
    $<HTMLButtonElement>($(h.root, '.offer__report'), 'button').click();
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect(h.pendings[0]!.signal!.aborted).toBe(false);
    const region = $(rowBy(h.root, 'Android Senior'), '.offer__report');
    expect(region.getAttribute('aria-busy')).toBe('true');
    h.pendings[0]!.resolve('## A. Role\n\nText');
    await flush();
    expect(texts($$($(rowBy(h.root, 'Android Senior'), '.offer__report'), 'h2'))).toEqual(['A. Role']);
  });

  it('keeps the keyboard focus on the report through the request: pending, error, then success', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    const region = openReport(h.root, 'Android Senior');
    $<HTMLButtonElement>(region, 'button').focus();
    $<HTMLButtonElement>(region, 'button').click();
    expect(document.activeElement).toBe(region);
    h.pendings[0]!.reject(new AiError('overloaded', 'x'));
    await flush();
    expect(document.activeElement).toBe($(region, 'button'));
    $<HTMLButtonElement>(region, 'button').click();
    expect(document.activeElement).toBe(region);
    h.pendings[1]!.resolve(REPORT);
    await flush();
    expect(region.querySelector('h2')).not.toBeNull();
    expect(document.activeElement).toBe(region);
  });

  it('does not move the focus when the user went elsewhere while the report was written', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    const region = openReport(h.root, 'Android Senior');
    $<HTMLButtonElement>(region, 'button').click();
    const elsewhere = box(h.root, 'Archi');
    elsewhere.focus();
    h.pendings[0]!.resolve(REPORT);
    await flush();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('renders the table of section B as a real table (and nothing unsafe in it)', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    openReport(h.root, 'Android Senior');
    $<HTMLButtonElement>($(h.root, '.offer__report'), 'button').click();
    h.pendings[0]!.resolve('## B. Correspondance\n\n| Exigence | Match | Extrait |\n| --- | --- | --- |\n| Kotlin | fort | <img src=x onerror=alert(1)> |\n| SQL | moyen | [x](javascript:alert(1)) |');
    await flush();
    const region = $(rowBy(h.root, 'Android Senior'), '.offer__report');
    expect(texts($$(region, 'th'))).toEqual(['Exigence', 'Match', 'Extrait']);
    expect($$(region, 'tbody tr').map((tr) => texts($$(tr, 'td')))).toEqual([
      ['Kotlin', 'fort', '<img src=x onerror=alert(1)>'],
      ['SQL', 'moyen', 'x)'],
    ]);
    expect($(region, '.md-table')).not.toBeNull();
    expect(region.textContent).not.toContain('---');
    expect(document.querySelectorAll('img')).toHaveLength(0);
    expect($$(region, 'a')).toHaveLength(0);
  });

  it('a hostile report is rendered as text: no script, no javascript: link', async () => {
    const h = mountApp();
    await toOffers(h, 'sk-test');
    openReport(h.root, 'Android Senior');
    $<HTMLButtonElement>($(h.root, '.offer__report'), 'button').click();
    h.pendings[0]!.resolve('## A. Résumé\n\n<script>alert(1)</script> [x](javascript:alert(1)) <img src=x onerror=alert(1)>');
    await flush();
    expect(document.querySelectorAll('script, img')).toHaveLength(0);
    expect($$(h.root, '.offer__report a')).toHaveLength(0);
    expect($(h.root, '.offer__report').textContent).toContain('<script>alert(1)</script>');
  });
});

describe('in the app: the hostile title and the ids', () => {
  it('a hostile title is text, and an id with quotes or a colon can be ticked, opened and prepared', async () => {
    const bad = '<img src=x onerror=alert(1)>';
    const h = mountApp({ listings: [S(L('x:"\'] ,[id=y', bad), 4.1, 'apply'), S(L('y', 'Normal'), 3, 'research')] });
    await toOffers(h, 'sk-test');
    expect(document.querySelectorAll('img')).toHaveLength(0);
    check(box(h.root, bad), true);
    expect($(h.root, '#jobs-offers-selected').textContent).toBe('1 offre(s) cochée(s)');
    openReport(h.root, bad);
    $<HTMLButtonElement>(h.root, '#jobs-offers-prepare').click();
    expect($$(h.root, 'section.dossier').map((s) => [s.dataset.listingId, s.querySelector('h2')!.textContent])).toEqual([['x:"\'] ,[id=y', bad]]);
    expect(document.querySelectorAll('img')).toHaveLength(0);
  });
});
