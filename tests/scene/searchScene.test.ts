// @vitest-environment jsdom
// Search mode of the hiring floor: three new desks (search, links, scoring) driven
// by real search events only. The analysis mode is covered, unchanged, by scene.test.ts.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gsap } from 'gsap';
import { setLang } from '../../src/i18n';
import { fr } from '../../src/i18n/fr';
import { en } from '../../src/i18n/en';
import type { Listing } from '../../src/search/types';
import { MAX_LINES, initialState, reduce, type SceneState } from '../../src/scene/rooms';
import {
  MAX_TITLE_CHARS,
  reduceSearch,
  searchAnnouncement,
  setSourceLabelResolver,
  sourceLabel,
  type SearchSceneEvent,
} from '../../src/scene/searchEvents';
import { PASTE_POINT, SPOTS, roomRect } from '../../src/scene/floorplan';
import { computeViewBox } from '../../src/scene/camera';
import { createScene, createSearchScene } from '../../src/ui/screens/scene';

function listing(title: string, sourceId = 'free-work'): Listing {
  return {
    id: `id-${title}`,
    sourceId,
    title,
    contract: 'freelance',
    remote: 'partial',
    description: '',
    lang: 'fr',
  };
}

const started = (sourceId: string): SearchSceneEvent => ({ type: 'source_started', sourceId });
const got = (title: string, sourceId = 'free-work'): SearchSceneEvent => ({ type: 'listing', listing: listing(title, sourceId) });
const srcDone = (sourceId: string, count: number): SearchSceneEvent => ({ type: 'source_done', sourceId, count });
const srcErr = (
  sourceId: string,
  reason: 'blocked' | 'timeout' | 'changed' | 'forbidden' = 'blocked',
): SearchSceneEvent => ({ type: 'source_error', sourceId, reason });

function run(events: SearchSceneEvent[], from: SceneState = initialState()): SceneState {
  return events.reduce(reduceSearch, from);
}

const T1 = 'Développeur Android Senior — mission 6 mois';
const T2 = 'Tech Lead Android (Automotive)';
const T3 = 'Lead mobile Kotlin';

describe('reduceSearch (pure state machine)', () => {
  beforeEach(() => setLang('fr'));

  it('initial state has the three new desks idle, next to the analysis rooms', () => {
    const s = initialState();
    for (const r of ['search', 'links', 'scoring'] as const) {
      expect(s.rooms[r]).toEqual({ status: 'idle', lines: [], findings: 0 });
    }
    expect(s.rooms.ats).toEqual({ status: 'idle', lines: [], findings: 0 });
    expect(s.waitingPaste).toBe(false);
  });

  it('source_started, three listings, source_done: secretary at search, titles in lines, folder 1', () => {
    let s = reduceSearch(initialState(), started('free-work'));
    expect(s.secretaryAt).toBe('search');
    expect(s.active).toBe('search');
    expect(s.rooms.search.status).toBe('active');
    expect(s.rooms.search.lines).toEqual(['Lecture : Free-Work']);
    s = run([got(T1), got(T2), got(T3), srcDone('free-work', 3)], s);
    expect(s.secretaryAt).toBe('search');
    expect(s.rooms.search.lines).toEqual(['Lecture : Free-Work', T1, T2, T3, 'Free-Work : 3 annonce(s)']);
    expect(s.rooms.search.status).toBe('done');
    expect(s.folder).toBe(1);
  });

  it('source_error marks the desk in error with its reason, and the next source still starts', () => {
    let s = run([started('free-work'), srcErr('free-work', 'blocked')]);
    expect(s.rooms.search.status).toBe('error');
    expect(s.rooms.search.errorReason).toBe('blocked');
    expect(s.rooms.search.lines).toEqual(['Lecture : Free-Work', 'Free-Work : accès bloqué']);
    expect(s.folder).toBe(0);
    expect(s.done).toBe(false);
    s = run([started('apec'), got(T1, 'apec'), srcDone('apec', 1)], s);
    expect(s.secretaryAt).toBe('search');
    expect(s.rooms.search.status).toBe('done');
    expect(s.rooms.search.errorReason).toBeUndefined();
    expect(s.rooms.search.lines.slice(-3)).toEqual(['Lecture : APEC', T1, 'APEC : 1 annonce(s)']);
    expect(s.folder).toBe(1);
  });

  it('an unknown error reason falls back to the generic label, never the raw key', () => {
    const odd = { type: 'source_error', sourceId: 'apec', reason: 'weird' } as unknown as SearchSceneEvent;
    const s = run([started('apec'), odd]);
    expect(s.rooms.search.lines.at(-1)).toBe('APEC : échec de lecture');
    expect(searchAnnouncement(odd)).toBe('APEC : erreur (échec de lecture)');
  });

  it('links_waiting sends the secretary to the links desk, waiting for the paste; links_pasted files it', () => {
    let s = run([started('free-work'), srcDone('free-work', 0), { type: 'links_waiting', sourceId: 'indeed' }]);
    expect(s.secretaryAt).toBe('links');
    expect(s.active).toBe('links');
    expect(s.waitingPaste).toBe(true);
    expect(s.rooms.links.status).toBe('active');
    expect(s.rooms.links.lines).toEqual(['À ouvrir : Indeed']);
    expect(s.folder).toBe(1);
    s = reduceSearch(s, { type: 'links_pasted', sourceId: 'indeed' });
    expect(s.waitingPaste).toBe(false);
    expect(s.secretaryAt).toBe('links');
    expect(s.rooms.links.status).toBe('done');
    expect(s.rooms.links.lines).toEqual(['À ouvrir : Indeed', 'Collé : Indeed']);
    expect(s.folder).toBe(2);
  });

  it('a listing arriving while the links desk is active is written on the links desk', () => {
    const s = run([{ type: 'links_waiting', sourceId: 'indeed' }, got(T2, 'indeed')]);
    expect(s.rooms.links.lines).toEqual(['À ouvrir : Indeed', T2]);
    expect(s.rooms.search.lines).toEqual([]);
  });

  it('scoring_started / scoring_done send the secretary to the scoring desk and close the previous one', () => {
    let s = run([started('free-work'), { type: 'scoring_started' }]);
    expect(s.secretaryAt).toBe('scoring');
    expect(s.active).toBe('scoring');
    expect(s.rooms.scoring.status).toBe('active');
    // search was left active without source_done: closed, not left glowing.
    expect(s.rooms.search.status).toBe('done');
    s = reduceSearch(s, { type: 'scoring_done', count: 12 });
    expect(s.secretaryAt).toBe('scoring');
    expect(s.rooms.scoring.status).toBe('done');
    expect(s.rooms.scoring.lines).toEqual(['12 offre(s) notée(s)']);
  });

  it('done brings the secretary back to reception, done: true, nothing left active or waiting', () => {
    const s = run([{ type: 'links_waiting', sourceId: 'indeed' }, { type: 'done' }]);
    expect(s.secretaryAt).toBe('reception');
    expect(s.done).toBe(true);
    expect(s.active).toBeNull();
    expect(s.waitingPaste).toBe(false);
    expect(s.rooms.links.status).toBe('done');
    expect(s.hasCv).toBe(false);
  });

  it('many listings keep only the last MAX_LINES lines', () => {
    const titles = Array.from({ length: MAX_LINES + 5 }, (_, i) => `offre ${i}`);
    const s = run([started('free-work'), ...titles.map((x) => got(x))]);
    expect(s.rooms.search.lines).toEqual(titles.slice(-MAX_LINES));
    expect(s.rooms.search.lines).toHaveLength(6);
  });

  it('caps an absurdly long title for display', () => {
    const long = 'x'.repeat(1000);
    const s = run([started('free-work'), got(long)]);
    expect(MAX_TITLE_CHARS).toBe(160);
    expect(s.rooms.search.lines.at(-1)).toBe(`${'x'.repeat(159)}…`);
    expect(run([started('free-work'), got('y'.repeat(160))]).rooms.search.lines.at(-1)).toBe('y'.repeat(160));
  });

  it('keeps a hostile title as plain data in the state', () => {
    const hostile = '<img src=x onerror=alert(1)>';
    const s = run([started('free-work'), got(hostile)]);
    expect(s.rooms.search.lines.at(-1)).toBe(hostile);
  });

  it('unknown sourceId falls back to the id text', () => {
    expect(sourceLabel('free-work')).toBe('Free-Work');
    expect(sourceLabel('wttj')).toBe('Welcome to the Jungle');
    expect(sourceLabel('mon-site')).toBe('mon-site');
    const s = run([started('mon-site'), srcDone('mon-site', 2)]);
    expect(s.rooms.search.lines).toEqual(['Lecture : mon-site', 'mon-site : 2 annonce(s)']);
  });

  it('does not mutate the previous state and ignores unknown events', () => {
    const a = initialState();
    const b = reduceSearch(a, started('apec'));
    expect(a.rooms.search.status).toBe('idle');
    expect(a.secretaryAt).toBe('reception');
    expect(b).not.toBe(a);
    const odd = { type: 'room_started', room: 'ats' } as unknown as SearchSceneEvent;
    expect(reduceSearch(b, odd)).toBe(b);
  });

  it('the analysis reducer ignores the search desks (analysis unchanged)', () => {
    const a = initialState();
    const s = reduce(a, { type: 'room_started', room: 'ats' });
    expect(s.rooms.search).toBe(a.rooms.search);
    expect(s.rooms.search.status).toBe('idle');
    expect(s.waitingPaste).toBe(false);
  });
});

describe('searchAnnouncement', () => {
  it('announces every event type in French', () => {
    setLang('fr');
    expect(searchAnnouncement(started('free-work'))).toBe('Lecture de Free-Work');
    expect(searchAnnouncement(got(T1))).toBeNull();
    expect(searchAnnouncement(srcDone('apec', 4))).toBe('APEC : 4 annonce(s) reçue(s)');
    expect(searchAnnouncement(srcErr('apec', 'blocked'))).toBe('APEC : erreur (accès bloqué)');
    expect(searchAnnouncement(srcErr('apec', 'timeout'))).toBe('APEC : erreur (délai dépassé)');
    expect(searchAnnouncement(srcErr('apec', 'changed'))).toBe('APEC : erreur (aucune annonce reconnue)');
    setLang('en');
    expect(searchAnnouncement(srcErr('apec', 'changed'))).toBe('APEC: error (no listing recognised)');
    setLang('fr');
    expect(searchAnnouncement(srcErr('apec', 'forbidden'))).toBe('APEC : erreur (lecture interdite)');
    expect(searchAnnouncement({ type: 'links_waiting', sourceId: 'indeed' })).toBe(
      'Indeed : ouvrez le lien, puis collez les résultats.',
    );
    expect(searchAnnouncement({ type: 'links_pasted', sourceId: 'indeed' })).toBe('Indeed : résultats collés');
    expect(searchAnnouncement({ type: 'scoring_started' })).toBe('Notation des offres : en cours');
    expect(searchAnnouncement({ type: 'scoring_done', count: 7 })).toBe('7 offre(s) notée(s)');
    expect(searchAnnouncement({ type: 'done' })).toBe('Recherche terminée.');
    expect(searchAnnouncement({ type: 'nope' } as unknown as SearchSceneEvent)).toBeNull();
  });

  it('announces in English', () => {
    setLang('en');
    expect(searchAnnouncement(started('free-work'))).toBe('Reading Free-Work');
    expect(searchAnnouncement(srcErr('apec', 'blocked'))).toBe('APEC: error (access blocked)');
    expect(searchAnnouncement({ type: 'done' })).toBe('Search complete.');
    setLang('fr');
  });
});

describe('search desks: geometry and colours', () => {
  it('places the three desks on the top row, door line = spot x, analysis spots unchanged', () => {
    expect(SPOTS.search).toEqual({ x: 92, y: 172 });
    expect(SPOTS.links).toEqual({ x: 244, y: 172 });
    expect(SPOTS.scoring).toEqual({ x: 396, y: 172 });
    expect(roomRect('search')).toEqual({ x: 16, y: 16, w: 152, h: 180 });
    expect(roomRect('scoring')).toEqual({ x: 320, y: 16, w: 152, h: 180 });
    // analysis geometry is untouched
    expect(SPOTS.reception).toEqual({ x: 92, y: 290 });
    expect(SPOTS.ats).toEqual({ x: 92, y: 172 });
    expect(SPOTS.writer).toEqual({ x: 396, y: 274 });
  });

  it('the camera keeps each desk inside the plan on a phone', () => {
    for (const p of [SPOTS.search, SPOTS.links, SPOTS.scoring]) {
      const v = computeViewBox(375, 551, p, true);
      expect(p.x).toBeGreaterThanOrEqual(v.x);
      expect(p.x).toBeLessThanOrEqual(v.x + v.w);
      expect(p.y).toBeGreaterThanOrEqual(v.y);
      expect(p.y).toBeLessThanOrEqual(v.y + v.h);
    }
  });

  it('every new desk paints its floor with a tint token checked by contrast.test.ts', () => {
    const css = readFileSync(resolve(__dirname, '../../src/scene/scene.css'), 'utf8');
    const contrastTest = readFileSync(resolve(__dirname, 'contrast.test.ts'), 'utf8');
    for (const r of ['search', 'links', 'scoring', 'lounge']) {
      expect(css).toContain(`.sc-room-${r} .sc-rt { fill: var(--rt-${r}); }`);
      expect(css.match(new RegExp(`--rt-${r}:`, 'g'))).toHaveLength(2); // light + dark
      expect(contrastTest).toContain(`'${r}'`);
    }
  });

  it('new labels exist in both languages', () => {
    for (const k of ['scene.room.search', 'scene.room.links', 'scene.room.scoring', 'scene.room.lounge', 'scene.sub.search', 'scene.sub.links', 'scene.sub.scoring', 'scene.search.ready', 'scene.search.paste', 'scene.search.label']) {
      expect(fr[k], k).toBeTruthy();
      expect(en[k], k).toBeTruthy();
    }
  });
});

type Mql = MediaQueryList & { listeners: Set<unknown> };
function stubMatchMedia(reduced: boolean, narrow = false) {
  const lists: Mql[] = [];
  const fn = vi.fn((query: string) => {
    const listeners = new Set<unknown>();
    const mql = {
      media: query,
      matches: query.includes('reduce') ? reduced : query.includes('max-width') ? narrow : false,
      listeners,
      onchange: null,
      addEventListener: vi.fn((_t: string, l: unknown) => listeners.add(l)),
      removeEventListener: vi.fn((_t: string, l: unknown) => listeners.delete(l)),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as unknown as Mql;
    lists.push(mql);
    return mql;
  });
  return { fn: fn as unknown as (q: string) => MediaQueryList, lists };
}

function translateOf(el: Element | null): { x: number; y: number } {
  const m = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)\s*\)/.exec(el?.getAttribute('transform') ?? '');
  if (!m) throw new Error('no translate');
  return { x: Number(m[1]), y: Number(m[2]) };
}

describe('search scene (DOM)', () => {
  let root: HTMLElement;
  beforeEach(() => {
    setLang('fr');
    root = document.createElement('div');
    document.body.appendChild(root);
  });
  afterEach(() => {
    root.remove();
    gsap.globalTimeline.clear();
  });

  it('draws the three search desks and the lounge, not the analysis panel rooms', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    for (const r of ['search', 'links', 'scoring', 'lounge', 'reception', 'reportScore', 'writer', 'archive']) {
      expect(root.querySelector(`[data-room="${r}"]`), r).not.toBeNull();
    }
    for (const r of ['ats', 'recruiter', 'managerCeo', 'colleagueRival']) {
      expect(root.querySelector(`[data-room="${r}"]`), r).toBeNull();
    }
    expect(root.querySelector('[data-room="search"] .sc-name')?.textContent).toBe('Recherche');
    expect(root.querySelector('[data-room="links"] .sc-name')?.textContent).toBe('Liens à ouvrir');
    expect(root.querySelector('[data-room="scoring"] .sc-name')?.textContent).toBe('Notation');
    expect(root.querySelector('[role="region"]')?.getAttribute('aria-label')).toBe(fr['scene.search.label']);
    scene.destroy();
  });

  it('the analysis scene still draws exactly its own rooms', () => {
    const scene = createScene(root, { matchMedia: stubMatchMedia(true).fn });
    const rooms = [...root.querySelectorAll('[data-room]')].map((g) => g.getAttribute('data-room'));
    expect(rooms).toEqual(['reception', 'ats', 'recruiter', 'managerCeo', 'colleagueRival', 'reportScore', 'writer', 'archive']);
    scene.destroy();
  });

  it('renders a hostile listing title as text, never as an element (ticker and caption)', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    const hostile = '<img src=x onerror=alert(1)>';
    scene.handle(started('free-work'));
    scene.handle(got(hostile));
    expect(root.querySelector('img')).toBeNull();
    const ticker = [...root.querySelectorAll('[data-room="search"] .scene-ticker p')].map((p) => p.textContent);
    expect(ticker).toEqual(['Lecture : Free-Work', hostile]);
    const caption = [...root.querySelectorAll('.scene__caption-lines li')].map((li) => li.textContent);
    expect(caption).toEqual(['Lecture : Free-Work', hostile]);
    scene.destroy();
  });

  it('an unknown source id is shown as text, never as markup', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    const odd = '<b>x</b>';
    scene.handle(started(odd));
    expect(root.querySelector('b')).toBeNull();
    expect(root.querySelector('[aria-live="polite"]')?.textContent).toBe(`Lecture de ${odd}`);
    scene.destroy();
  });

  it('under reduced motion the secretary changes desk without any trip', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    const sec = root.querySelector('[data-part="secretary"]');
    expect(translateOf(sec)).toEqual(SPOTS.reception);
    scene.handle(started('free-work'));
    expect(translateOf(sec)).toEqual(SPOTS.search);
    scene.handle({ type: 'links_waiting', sourceId: 'indeed' });
    // waits at the links door, corridor side, so the paste bubble never hides the ticker
    expect(translateOf(sec)).toEqual(PASTE_POINT);
    expect(PASTE_POINT).toEqual({ x: 244, y: 236 });
    scene.handle({ type: 'links_pasted', sourceId: 'indeed' });
    expect(translateOf(sec)).toEqual(SPOTS.links);
    scene.handle({ type: 'scoring_started' });
    expect(translateOf(sec)).toEqual(SPOTS.scoring);
    expect(gsap.globalTimeline.getChildren().length).toBe(0);
    scene.destroy();
  });

  it('walks (animated, not instant) when motion is allowed', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(false).fn });
    const sec = root.querySelector('[data-part="secretary"]');
    scene.handle(started('free-work'));
    expect(translateOf(sec)).not.toEqual(SPOTS.search);
    expect(gsap.globalTimeline.getChildren().length).toBeGreaterThan(0);
    scene.destroy();
  });

  it('marks the search desk in error with the reason pill, then clears it on the next source', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    scene.handle(started('free-work'));
    scene.handle(srcErr('free-work', 'blocked'));
    const desk = root.querySelector('[data-room="search"]')!;
    expect(desk.classList.contains('is-error')).toBe(true);
    expect(desk.querySelector('[data-part="status"]')?.textContent).toBe('accès bloqué');
    expect(root.querySelector('[aria-live="polite"]')?.textContent).toBe('Free-Work : erreur (accès bloqué)');
    scene.handle(started('apec'));
    expect(desk.classList.contains('is-error')).toBe(false);
    expect(desk.classList.contains('is-active')).toBe(true);
    expect(desk.querySelector('[data-part="status"]')?.textContent).toBe('');
    scene.destroy();
  });

  it('shows the paste bubble at the links desk, and the folder grows with each source', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    const sheets = () => root.querySelectorAll('[data-part="folder"] rect.sc-c-paper').length;
    scene.handle(started('free-work'));
    scene.handle(srcDone('free-work', 0));
    expect(sheets()).toBe(1);
    scene.handle({ type: 'links_waiting', sourceId: 'indeed' });
    const bubble = root.querySelector('[data-part="bubble"]')!;
    expect(bubble.getAttribute('visibility')).toBe('visible');
    expect(bubble.textContent).toBe(`? ${fr['scene.search.paste']}`);
    scene.handle({ type: 'links_pasted', sourceId: 'indeed' });
    expect(bubble.getAttribute('visibility')).toBe('hidden');
    expect(sheets()).toBe(2);
    scene.destroy();
  });

  it('done: back at reception with a "search complete" badge', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    scene.handle({ type: 'scoring_started' });
    scene.handle({ type: 'scoring_done', count: 3 });
    scene.handle({ type: 'done' });
    const sec = root.querySelector('[data-part="secretary"]');
    expect(translateOf(sec)).toEqual(SPOTS.reception);
    const badge = root.querySelector('[data-part="badge"]')!;
    expect(badge.getAttribute('visibility')).toBe('visible');
    expect(badge.textContent).toBe(fr['scene.search.ready']);
    expect(root.querySelector('.scene__caption-room')?.textContent).toBe(fr['scene.search.ready']);
    expect(scene.state.done).toBe(true);
    scene.destroy();
  });

  it('the ticker draws the last 3 lines; the caption keeps all 6', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    scene.handle(started('free-work'));
    for (let i = 0; i < 8; i++) scene.handle(got(`offre ${i}`));
    const ps = [...root.querySelectorAll('[data-room="search"] .scene-ticker p')].map((p) => p.textContent);
    expect(ps).toEqual(['offre 5', 'offre 6', 'offre 7']);
    const lis = [...root.querySelectorAll('.scene__caption-lines li')].map((li) => li.textContent);
    expect(lis).toEqual(['offre 2', 'offre 3', 'offre 4', 'offre 5', 'offre 6', 'offre 7']);
    scene.destroy();
  });

  it('destroy cleans up like the analysis scene', () => {
    const { fn, lists } = stubMatchMedia(false);
    const scene = createSearchScene(root, { matchMedia: fn });
    scene.handle(started('free-work'));
    scene.destroy();
    expect(gsap.globalTimeline.getChildren().length).toBe(0);
    for (const l of lists) expect(l.listeners.size).toBe(0);
    expect(root.childElementCount).toBe(0);
    expect(() => scene.handle({ type: 'done' })).not.toThrow();
  });
});

describe('fix round 1: final state of the search desk, pending paste, decor rooms', () => {
  let root: HTMLElement;
  beforeEach(() => {
    setLang('fr');
    root = document.createElement('div');
    document.body.appendChild(root);
  });
  afterEach(() => {
    root.remove();
    gsap.globalTimeline.clear();
    setLang('fr');
  });

  it('success, then error, then done: the desk ends done (not red), counting 1 success and 1 failure', () => {
    const s = run([started('free-work'), srcDone('free-work', 3), started('apec'), srcErr('apec'), { type: 'done' }]);
    expect(s.rooms.search.status).toBe('done');
    expect(s.rooms.search.findings).toBe(1);
    expect(s.rooms.search.errors).toBe(1);
  });

  it('only errors, then done: the desk stays in error', () => {
    const s = run([started('apec'), srcErr('apec', 'timeout'), { type: 'done' }]);
    expect(s.rooms.search.status).toBe('error');
    expect(s.rooms.search.findings).toBe(0);
    expect(s.rooms.search.errors).toBe(1);
    expect(s.rooms.search.errorReason).toBe('timeout');
  });

  it('a search desk never used keeps its idle status at done', () => {
    const s = run([{ type: 'scoring_started' }, { type: 'done' }]);
    expect(s.rooms.search.status).toBe('idle');
  });

  it('DOM: a partial success shows a neutral "1 source(s) en échec" pill, not the red one', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    for (const e of [started('free-work'), srcDone('free-work', 3), started('apec'), srcErr('apec'), { type: 'done' } as SearchSceneEvent]) {
      scene.handle(e);
    }
    const desk = root.querySelector('[data-room="search"]')!;
    expect(desk.classList.contains('is-done')).toBe(true);
    expect(desk.classList.contains('is-error')).toBe(false);
    expect(desk.classList.contains('is-partial')).toBe(true);
    expect(desk.querySelector('[data-part="status"]')?.textContent).toBe('1 source(s) en échec');
    scene.destroy();
  });

  it('DOM: two errors and one success -> "2 source(s) en échec"; English label', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    for (const e of [started('apec'), srcErr('apec'), started('indeed'), srcErr('indeed', 'forbidden'), started('free-work'), srcDone('free-work', 1), { type: 'done' } as SearchSceneEvent]) {
      scene.handle(e);
    }
    const status = root.querySelector('[data-room="search"] [data-part="status"]')!;
    expect(status.textContent).toBe('2 source(s) en échec');
    scene.destroy();
    setLang('en');
    const en2 = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    for (const e of [started('free-work'), srcDone('free-work', 1), started('apec'), srcErr('apec'), { type: 'done' } as SearchSceneEvent]) {
      en2.handle(e);
    }
    expect(root.querySelector('[data-room="search"] [data-part="status"]')?.textContent).toBe('1 source(s) failed');
    en2.destroy();
  });

  it('DOM: errors only -> the desk stays red with the reason pill after done', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    for (const e of [started('apec'), srcErr('apec'), { type: 'done' } as SearchSceneEvent]) scene.handle(e);
    const desk = root.querySelector('[data-room="search"]')!;
    expect(desk.classList.contains('is-error')).toBe(true);
    expect(desk.classList.contains('is-partial')).toBe(false);
    expect(desk.querySelector('[data-part="status"]')?.textContent).toBe('accès bloqué');
    scene.destroy();
  });

  it('a pending paste survives source events; only links_pasted or done clear it', () => {
    let s = run([{ type: 'links_waiting', sourceId: 'indeed' }, started('free-work'), got(T1), srcDone('free-work', 1)]);
    expect(s.waitingPaste).toBe(true);
    expect(s.secretaryAt).toBe('links');
    expect(s.rooms.links.status).toBe('active');
    expect(s.rooms.search.lines).toEqual(['Lecture : Free-Work', T1, 'Free-Work : 1 annonce(s)']);
    s = run([started('apec'), srcErr('apec')], s);
    expect(s.waitingPaste).toBe(true);
    s = reduceSearch(s, { type: 'links_pasted', sourceId: 'indeed' });
    expect(s.waitingPaste).toBe(false);
    expect(s.rooms.links.status).toBe('done');
    const d = run([{ type: 'links_waiting', sourceId: 'indeed' }, { type: 'done' }]);
    expect(d.waitingPaste).toBe(false);
  });

  it('DOM: the paste bubble stays and the secretary keeps waiting at the links door during a source', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    scene.handle({ type: 'links_waiting', sourceId: 'indeed' });
    scene.handle(started('free-work'));
    scene.handle(srcDone('free-work', 0));
    const bubble = root.querySelector('[data-part="bubble"]')!;
    expect(bubble.getAttribute('visibility')).toBe('visible');
    expect(translateOf(root.querySelector('[data-part="secretary"]'))).toEqual(PASTE_POINT);
    scene.handle({ type: 'links_pasted', sourceId: 'indeed' });
    expect(bubble.getAttribute('visibility')).toBe('hidden');
    expect(translateOf(root.querySelector('[data-part="secretary"]'))).toEqual(SPOTS.links);
    scene.destroy();
  });

  it('search mode draws the report and writer rooms as plain decor; analysis keeps them live', () => {
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    for (const r of ['reportScore', 'writer']) {
      const g = root.querySelector(`[data-room="${r}"]`)!;
      expect(g.querySelector('.scene-ticker'), r).toBeNull();
      expect(g.querySelector('.sc-sub'), r).toBeNull();
      expect(g.querySelector('[data-part="status"]'), r).toBeNull();
    }
    scene.destroy();
    const a = createScene(root, { matchMedia: stubMatchMedia(true).fn });
    expect(root.querySelector('[data-room="writer"] .sc-sub')?.textContent).toBe('réécrit le CV');
    expect(root.querySelector('[data-room="writer"] .scene-ticker')).not.toBeNull();
    a.destroy();
  });
});

describe('parse_failed (a pasted page that could not be read)', () => {
  const waiting = (sourceId: string): SearchSceneEvent => ({ type: 'links_waiting', sourceId });
  const pasted = (sourceId: string): SearchSceneEvent => ({ type: 'links_pasted', sourceId });
  const parseFailed = (sourceId: string): SearchSceneEvent => ({ type: 'source_error', sourceId, reason: 'parse_failed' });

  it('turns the links desk red with its reason line, counts one failure, leaves the search desk status alone', () => {
    const s = run([waiting('indeed'), pasted('indeed'), parseFailed('indeed')]);
    expect(s.rooms.links.status).toBe('error');
    expect(s.rooms.links.errorReason).toBe('parse_failed');
    expect(s.rooms.links.lines.at(-1)).toBe('Indeed : lecture du collage impossible');
    expect(s.rooms.search.status).toBe('idle');
    expect(s.rooms.search.errors).toBe(1);
    expect(s.waitingPaste).toBe(false);
    expect(s.done).toBe(false);
  });

  it('engine success + failed paste: the search ends done with 1 success and 1 failure (partial), not red', () => {
    const s = run([started('free-work'), srcDone('free-work', 3), waiting('indeed'), pasted('indeed'), parseFailed('indeed'), { type: 'done' }]);
    expect(s.rooms.search.status).toBe('done');
    expect(s.rooms.search.findings).toBe(1);
    expect(s.rooms.search.errors).toBe(1);
    expect(s.rooms.links.status).toBe('error');
  });

  it('one pasted source read + one failed: the search ends done (the read paste is a success)', () => {
    const s = run([waiting('apec'), pasted('apec'), waiting('indeed'), pasted('indeed'), parseFailed('indeed'), { type: 'done' }]);
    expect(s.rooms.search.status).toBe('done');
    expect(s.rooms.search.findings).toBe(1);
    expect(s.rooms.search.errors).toBe(1);
  });

  it('a single failed paste and nothing else: the search desk ends in error', () => {
    const s = run([waiting('indeed'), pasted('indeed'), parseFailed('indeed'), { type: 'done' }]);
    expect(s.rooms.search.status).toBe('error');
    expect(s.rooms.search.findings).toBe(0);
    expect(s.rooms.search.errors).toBe(1);
  });

  it('announces it in French and English', () => {
    expect(searchAnnouncement(parseFailed('indeed'))).toBe('Indeed : erreur (lecture du collage impossible)');
    setLang('en');
    expect(searchAnnouncement(parseFailed('indeed'))).toBe('Indeed: error (could not read the pasted results)');
    setLang('fr');
  });

  it('pasted listings land on the links desk (ticker), not on the search desk', () => {
    const s = run([waiting('indeed'), pasted('indeed'), got(T1, 'indeed'), got(T2, 'indeed')]);
    expect(s.rooms.links.lines.slice(-2)).toEqual([T1, T2]);
    expect(s.rooms.search.lines).toEqual([]);
  });
});

describe('links_skipped (a paste the user skipped or left blank)', () => {
  beforeEach(() => setLang('fr'));
  const waiting = (sourceId: string): SearchSceneEvent => ({ type: 'links_waiting', sourceId });
  const skipped = (sourceId: string): SearchSceneEvent => ({ type: 'links_skipped', sourceId });

  it('clears the pending paste and releases the links desk, without an error and without a finding', () => {
    const s = run([waiting('indeed'), skipped('indeed')]);
    expect(s.waitingPaste).toBe(false);
    expect(s.rooms.links.status).toBe('done');
    expect(s.rooms.links.errorReason).toBeUndefined();
    expect(s.rooms.links.errors).toBeUndefined();
    expect(s.rooms.links.findings).toBe(0);
    expect(s.rooms.links.lines).toEqual(['À ouvrir : Indeed', 'Passé : Indeed']);
    expect(s.rooms.search.errors).toBeUndefined();
    expect(s.secretaryAt).toBe('links');
    expect(s.folder).toBe(0);
    expect(s.done).toBe(false);
  });

  it('the next source is asked normally after a skip, and a source started meanwhile moves the secretary on', () => {
    let s = run([waiting('apec'), skipped('apec'), waiting('indeed')]);
    expect(s.waitingPaste).toBe(true);
    expect(s.rooms.links.status).toBe('active');
    s = run([skipped('indeed'), { type: 'scoring_started' }], s);
    expect(s.secretaryAt).toBe('scoring');
    expect(s.rooms.links.status).toBe('done');
  });

  it('a skip is not a failure in the final verdict: engine success + skip ends done, no partial count', () => {
    const s = run([started('free-work'), srcDone('free-work', 2), waiting('indeed'), skipped('indeed'), { type: 'done' }]);
    expect(s.rooms.search.status).toBe('done');
    expect(s.rooms.search.findings).toBe(1);
    expect(s.rooms.search.errors).toBeUndefined();
  });

  it('announces it in French and English', () => {
    expect(searchAnnouncement(skipped('indeed'))).toBe('Indeed : source passée');
    setLang('en');
    expect(searchAnnouncement(skipped('indeed'))).toBe('Indeed: source skipped');
    expect(run([waiting('indeed'), skipped('indeed')]).rooms.links.lines.at(-1)).toBe('Skipped: Indeed');
    setLang('fr');
  });

  it('DOM: the bubble disappears and the secretary leaves the paste point for the links desk', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const scene = createSearchScene(root, { matchMedia: stubMatchMedia(true).fn });
    scene.handle(waiting('indeed'));
    const bubble = root.querySelector('[data-part="bubble"]')!;
    expect(bubble.getAttribute('visibility')).toBe('visible');
    expect(translateOf(root.querySelector('[data-part="secretary"]'))).toEqual(PASTE_POINT);
    scene.handle(skipped('indeed'));
    expect(bubble.getAttribute('visibility')).toBe('hidden');
    expect(translateOf(root.querySelector('[data-part="secretary"]'))).toEqual(SPOTS.links);
    expect(root.querySelector('[data-room="links"]')!.classList.contains('is-error')).toBe(false);
    scene.destroy();
    root.remove();
  });
});

describe('source labels beyond the default catalogue', () => {
  const custom = (id: string): string | undefined => (id === 'custom-mon-site-1' ? 'Mon site' : undefined);

  it('an explicit resolver gives a custom label; the default catalogue and the raw id still work', () => {
    expect(sourceLabel('custom-mon-site-1', custom)).toBe('Mon site');
    expect(sourceLabel('free-work', custom)).toBe('Free-Work');
    expect(sourceLabel('custom-inconnu', custom)).toBe('custom-inconnu');
  });

  it('the resolver set by the screen reaches the reducer lines and the announcements, and can be cleared', () => {
    setSourceLabelResolver(custom);
    try {
      const s = run([{ type: 'links_waiting', sourceId: 'custom-mon-site-1' }]);
      expect(s.rooms.links.lines.at(-1)).toContain('Mon site');
      expect(searchAnnouncement({ type: 'links_pasted', sourceId: 'custom-mon-site-1' })).toBe('Mon site : résultats collés');
      expect(searchAnnouncement({ type: 'links_pasted', sourceId: 'custom-x' })).toBe('custom-x : résultats collés');
    } finally {
      setSourceLabelResolver(undefined);
    }
    expect(searchAnnouncement({ type: 'links_pasted', sourceId: 'custom-mon-site-1' })).toBe('custom-mon-site-1 : résultats collés');
  });
});
