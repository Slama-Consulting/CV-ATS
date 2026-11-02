// @vitest-environment jsdom
// One end-to-end walk of "Trouver des missions" with the REAL wiring: the real orchestrator
// (runSearch), paste reading, rule scoring, automatic report, scene, offers screen, dossier
// (tailored CV + letter, invention guard) and Markdown preview. Faked: the AI client (answers
// routed by prompt), document extraction, storage (in memory, recording every write), confirm,
// the PDF export and the timers. No engine meta tag in the page: detectEngine makes no request.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient, CompleteOpts } from '../../src/ai/client';
import { setLang } from '../../src/i18n';
import { setSourceLabelResolver } from '../../src/scene/searchEvents';
import { parsePastedResults } from '../../src/search/parsePaste';
import { PROFILE_KEY, validateProfile } from '../../src/search/profile';
import { REPORT_SECTIONS } from '../../src/search/report';
import { scoreListing } from '../../src/search/rules';
import { KEY_STORAGE, MIN_STEP_MS, createApp } from '../../src/ui/app';

const CV_TEXT = [
  'Jane Doe',
  'jane@example.com',
  'Expérience',
  'Développeuse Android chez Acme 2019 - 2023',
  'Compétences : Kotlin, Android, Jetpack Compose, tests automatisés.',
].join('\n');
const API_KEY = 'sk-ant-e2e-SECRET-key';

const QUOTE = 'Développeur Android Kotlin freelance chez Globex - mission en télétravail complet, TJM 550 € / jour, Paris.';
const PASTE = ['Résultats Indeed', QUOTE, 'Publiée récemment', 'Postuler'].join('\n');
const PASTE_REPLY = JSON.stringify({
  offers: [
    {
      title: 'Développeur Android Kotlin',
      company: 'Globex',
      contract: 'freelance',
      remote: 'full',
      rateMin: 550,
      rateUnit: 'day',
      location: 'Paris',
      quote: QUOTE,
    },
  ],
});
const REPORT_TITLES = ['Résumé du rôle', 'Correspondance avec votre CV', 'Niveau et stratégie', 'Tarif et demande', 'Plan de personnalisation', "Plan d'entretien", "Légitimité de l'annonce"];
const REPORT_REPLY = REPORT_SECTIONS.map((s, i) => `## ${s}. ${REPORT_TITLES[i]}\n\nUne mission android en kotlin, en télétravail complet.`).join('\n\n');
const TAILORED_CV = [
  '# Jane Doe',
  '',
  'jane@example.com',
  '',
  '## Expérience',
  '',
  '- Développeuse Android chez Acme, 2019 - 2023',
  '',
  '## Compétences',
  '',
  '- Kotlin, Android, Jetpack Compose, tests automatisés',
].join('\n');
const FILLER = ['mission', 'android', 'kotlin', 'équipe', 'qualité', 'produit', 'code', 'tests'];
const LETTER_BODY = Array.from({ length: 377 }, (_, i) => FILLER[i % FILLER.length]).join(' ');
const LETTER_REPLY = `Madame, Monsieur,\n\n${LETTER_BODY}\n\nCordialement.`;

type Route = 'paste' | 'report' | 'cv' | 'letter';

function routeOf(o: CompleteOpts): Route {
  if (o.schemaName === 'pasted_offers') return 'paste';
  if (o.system.startsWith('Tu évalues une offre de mission')) return 'report';
  if (o.system.startsWith('Tu réécris un CV')) return 'cv';
  if (o.system.startsWith('Tu rédiges une lettre de motivation')) return 'letter';
  throw new Error(`unexpected request: ${o.system.slice(0, 60)}`);
}

const REPLIES: Record<Route, string> = { paste: PASTE_REPLY, report: REPORT_REPLY, cv: TAILORED_CV, letter: LETTER_REPLY };

/** An in-memory Storage that records every key written. */
class RecordingStorage implements Storage {
  private map = new Map<string, string>();
  written: string[] = [];
  get length(): number {
    return this.map.size;
  }
  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.written.push(k);
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
  clear(): void {
    this.map.clear();
  }
  entries(): [string, string][] {
    return [...this.map.entries()];
  }
}

const $ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const $$ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T[] => Array.from(root.querySelectorAll<T>(sel));
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function check(el: HTMLInputElement, on: boolean): void {
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
/** Lets promises settle under fake timers, without moving the clock. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(0);
}

let root: HTMLElement | undefined;
let app: { destroy(): void } | undefined;

beforeEach(() => {
  setLang('fr');
  vi.useFakeTimers();
});
afterEach(() => {
  app?.destroy();
  root?.remove();
  app = undefined;
  root = undefined;
  setSourceLabelResolver(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Trouver des missions, end to end with the real wiring', () => {
  it('CV → titles → one paste source → offers with its score → dossier → PDF; only the profile is stored', async () => {
    expect(document.querySelector('meta[name="engine-token"]')).toBeNull();
    const fetchSpy = vi.fn(async () => {
      throw new Error('no network in this test');
    });
    vi.stubGlobal('fetch', fetchSpy);
    const calls: Route[] = [];
    const complete = vi.fn(async (o: CompleteOpts) => {
      const r = routeOf(o);
      calls.push(r);
      return REPLIES[r];
    });
    const client: AiClient = { complete, probe: vi.fn(async () => {}), estimateCostEur: (chars, out) => (chars / 3.5 + out * 5) / 1e6 };
    const storage = new RecordingStorage();
    const exportPdf = vi.fn();
    const confirm = vi.fn(() => true);
    const createClient = vi.fn(() => client);

    root = document.createElement('div');
    document.body.appendChild(root);
    app = createApp(root, {
      createClient,
      extractDocument: vi.fn(async () => ({ text: CV_TEXT, pages: 1, hasText: true })),
      storage: () => storage,
      confirm,
      exportPdf,
    });
    const r = root;

    // Screen 1: the tab, the CV, the key (not remembered), Continuer.
    $<HTMLButtonElement>(r, '#tab-jobs').click();
    await settle();
    expect(fetchSpy).not.toHaveBeenCalled(); // no engine meta: no /ping
    type($(r, '#jcv-text'), CV_TEXT);
    type($(r, '#api-key'), API_KEY);
    $<HTMLButtonElement>(r, '#jobs-continue').click();
    await settle();
    expect(r.querySelector('#jobs-titles-heading')).not.toBeNull();

    // Screen 2: only Indeed (a link + paste source), then the confirmation.
    for (const b of $$<HTMLInputElement>(r, '#jobs-sources input[type="checkbox"]')) check(b, false);
    const indeed = $$<HTMLInputElement>(r, '#jobs-sources input[type="checkbox"]').find((b) => r.querySelector(`label[for="${b.id}"]`)?.textContent === 'Indeed')!;
    check(indeed, true);
    $<HTMLButtonElement>(r, '#jobs-launch').click();
    await settle();

    // Screen 3: the real scene is mounted, the paste panel waits for Indeed.
    expect(r.querySelector('#jobs-search-heading')).not.toBeNull();
    expect(r.querySelector('section.scene')).not.toBeNull();
    expect($(r, '#paste-title').textContent).toBe('Résultats de Indeed');
    type($(r, '#paste-text'), PASTE);
    $<HTMLButtonElement>(r, '#paste-analyze').click();
    await settle();
    expect(calls).toEqual(['paste']);
    // The scoring step lasts MIN_STEP_MS: nothing is summarised before the clock moves.
    expect(r.querySelector('#jobs-summary')).toBeNull();
    await vi.advanceTimersByTimeAsync(MIN_STEP_MS);
    await settle();
    expect(calls).toEqual(['paste', 'report']); // the automatic report of the best offer
    expect($(r, '#jobs-summary-msg').textContent).toBe('Recherche terminée : 1 offre(s) retenue(s).');

    // Screen 4: one row, its rule score (the real rules on the real parsed listing).
    $<HTMLButtonElement>(r, '#jobs-see-offers').click();
    const rows = $$(r, '#jobs-offers-list > li');
    expect(rows).toHaveLength(1);
    expect($(rows[0]!, 'label').textContent).toBe('Développeur Android Kotlin');
    const profile = validateProfile(JSON.parse(storage.getItem(PROFILE_KEY)!));
    expect(profile.sourceIds).toEqual(['indeed']);
    const [parsed] = await parsePastedResults({ ...client, complete: async () => PASTE_REPLY }, PASTE, 'indeed');
    const rule = scoreListing(parsed!, CV_TEXT, profile);
    expect($(rows[0]!, '.offer__score').textContent).toBe(`${rule.score.toFixed(1).replace('.', ',')} / 5`);

    // Screen 5 → 6: tick it, prepare, write the dossier.
    check($<HTMLInputElement>(rows[0]!, 'input[type="checkbox"]'), true);
    $<HTMLButtonElement>(r, '#jobs-offers-prepare').click();
    expect(r.querySelector('#jobs-dossiers-heading')).not.toBeNull();
    const sec = $(r, 'section.dossier');
    $<HTMLButtonElement>(sec, '.dossier__prepare').click();
    await settle();
    expect(calls.slice(2).sort()).toEqual(['cv', 'letter']);
    const cvSrc = $<HTMLTextAreaElement>(r, 'textarea.dossier__src--cv');
    const letterSrc = $<HTMLTextAreaElement>(r, 'textarea.dossier__src--letter');
    expect(cvSrc.value).toBe(TAILORED_CV);
    expect(letterSrc.value).toContain(LETTER_BODY);
    expect(letterSrc.value).toContain('jane@example.com'); // the sender header comes from the CV
    expect($(r, '.dossier__preview--cv h1').textContent).toBe('Jane Doe');

    // Download the CV: one PDF export, no confirmation (no placeholder in it).
    $<HTMLButtonElement>(r, '.dossier__pdf--cv').click();
    expect(exportPdf).toHaveBeenCalledTimes(1);
    expect(exportPdf.mock.calls[0]![0]).toContain('Développeuse Android chez Acme');
    expect(confirm).not.toHaveBeenCalled();

    // What the whole flow left behind.
    expect(complete).toHaveBeenCalledTimes(4);
    expect(createClient).toHaveBeenCalledWith(API_KEY);
    expect(storage.entries().map(([k]) => k)).toEqual([PROFILE_KEY]);
    expect([...new Set(storage.written)]).toEqual([PROFILE_KEY]);
    expect(storage.getItem(KEY_STORAGE)).toBeNull();
    const everything = storage.entries().flat().join('\n');
    expect(everything).not.toContain(API_KEY);
    for (const piece of [CV_TEXT, 'jane@example.com', 'Acme', QUOTE, 'Globex', TAILORED_CV, LETTER_BODY, 'Résumé du rôle']) {
      expect(everything, piece).not.toContain(piece);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
