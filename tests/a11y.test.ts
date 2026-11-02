// @vitest-environment jsdom
// Accessibility contract, checked against the real app mount (real screens, real
// scene, real model-CV screen); only the pipeline, extraction and the network are faked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '../src/ai/client';
import type { ScoreResult } from '../src/core/score';
import { setLang } from '../src/i18n';
import { en } from '../src/i18n/en';
import { fr } from '../src/i18n/fr';
import type { PipelineEvent, PipelineInput, Question } from '../src/pipeline/pipeline';
import type { Finding } from '../src/types';
import { createApp, registerModelCvScreen, type AppDeps } from '../src/ui/app';
import { mountModelCv } from '../src/ui/screens/modelcv';
import { mountScene } from '../src/ui/screens/scene';

const CV_TEXT =
  'Jane Doe\njane@example.com\nExpérience\nDéveloppeuse Python chez Acme 2019 - 2023\nCompétences : Python, SQL, Docker, tests automatisés.';
const OFFER =
  'Nous recherchons un développeur Python pour rejoindre notre équipe. Vous serez en charge de la qualité et vous travaillerez avec les équipes produit sur Kubernetes et SQL.';

const partial: ScoreResult = { total: 50, kind: 'partial', parts: { ats: 20, keywords: 10 } };
const full = (total: number): ScoreResult => ({ total, kind: 'full', parts: { ats: 20, keywords: 20, reviewers: total - 40 } });
const findings: Finding[] = Array.from({ length: 3 }, (_, i) => ({
  quote: `quote ${i}`,
  problem: `problem ${i}`,
  flaggedBy: ['ats'],
  severity: 5,
}));

function fakeClient(): AiClient {
  return { complete: vi.fn(async () => ''), probe: vi.fn(async () => {}), estimateCostEur: () => 0.05 };
}

type Script = (emit: (e: PipelineEvent) => void, ask: (q: Question[]) => Promise<Record<string, string>>) => Promise<void>;

const finishedScript =
  (score: ScoreResult): Script =>
  async (emit) => {
    emit({ type: 'room_started', room: 'ats' });
    emit({ type: 'room_done', room: 'reportScore', result: { room: 'reportScore', verdict: 'scored', findings } });
    emit({ type: 'finished', score, before: score, cv: '# Jane Doe\n- Python' });
  };

const neverEnds: Script = async (emit) => {
  emit({ type: 'room_started', room: 'ats' });
  await new Promise(() => {});
};

let roots: HTMLElement[] = [];
let apps: { destroy(): void }[] = [];

function mount(script: Script = finishedScript(partial)): HTMLElement {
  const root = document.createElement('div');
  document.body.appendChild(root);
  roots.push(root);
  const deps: Partial<AppDeps> = {
    createClient: vi.fn(() => fakeClient()),
    runPipeline: vi.fn(async (_i: PipelineInput, emit: (e: PipelineEvent) => void, ask: (q: Question[]) => Promise<Record<string, string>>) => {
      await script(emit, ask);
    }) as unknown as AppDeps['runPipeline'],
    extractDocument: async () => ({ text: CV_TEXT, pages: 1, hasText: true }),
    mountScene: (r) => mountScene(r), // the real scene, to audit its SVG
    loadModelFile: async () => ['data:image/jpeg;base64,P1'],
    exportPdf: vi.fn(),
    confirm: () => false,
    storage: () => window.localStorage,
  };
  apps.push(createApp(root, deps));
  return root;
}

const $ = <T extends Element = HTMLElement>(root: ParentNode, sel: string): T => {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

async function toResults(script: Script, key = ''): Promise<HTMLElement> {
  const root = mount(script);
  type($(root, '#cv-text'), CV_TEXT);
  type($(root, '#offer-text'), OFFER);
  if (key) type($(root, '#api-key'), key);
  $<HTMLFormElement>(root, '#analyze-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await flush();
  $<HTMLButtonElement>(root, '#see-results').click();
  return root;
}

/** Accessible name per the practical subset of accname: aria-labelledby, aria-label, label, content, title. */
function accessibleName(el: Element): string {
  const doc = el.ownerDocument;
  const byIds = (el.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => doc.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();
  if (byIds) return byIds;
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria;
  if (el.id) {
    const label = Array.from(doc.querySelectorAll('label')).find((l) => l.getAttribute('for') === el.id);
    if (label?.textContent?.trim()) return label.textContent.trim();
  }
  const wrap = el.closest('label');
  if (wrap?.textContent?.trim()) return wrap.textContent.trim();
  if (el instanceof HTMLInputElement && ['submit', 'button'].includes(el.type) && el.value.trim()) return el.value.trim();
  if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement) && !(el instanceof HTMLSelectElement)) {
    const text = el.textContent?.trim();
    if (text) return text;
  }
  return el.getAttribute('title')?.trim() ?? '';
}

const CONTROLS = 'button, a[href], input:not([type="hidden"]), textarea, select, [role="button"], [role="tab"], [role="checkbox"]';

function expectNamedControls(root: HTMLElement, where: string): void {
  const controls = Array.from(root.querySelectorAll(CONTROLS));
  expect(controls.length, `${where}: some controls`).toBeGreaterThan(0);
  for (const c of controls) {
    expect(accessibleName(c), `${where}: <${c.tagName.toLowerCase()} id="${c.id}" class="${c.getAttribute('class')}">`).not.toBe('');
  }
}

function expectStructure(root: HTMLElement, where: string): void {
  // A CV previewed in the editor has its own h1, re-levelled with aria-level (nestUnderPageHeading).
  expect(root.querySelectorAll('h1:not([aria-level])'), `${where}: exactly one h1`).toHaveLength(1);
  expect(root.querySelectorAll('[role="heading"][aria-level="1"], h1[aria-level="1"]')).toHaveLength(0);
  expect(root.querySelectorAll('main'), `${where}: one main landmark`).toHaveLength(1);
  expect(root.querySelector('footer'), `${where}: footer`).not.toBeNull();
  expect(root.querySelector('[tabindex]:not([tabindex="0"]):not([tabindex="-1"])'), `${where}: no positive tabindex`).toBeNull();
  expect(Array.from(root.querySelectorAll('[tabindex]')).filter((e) => Number(e.getAttribute('tabindex')) > 0)).toEqual([]);
}

beforeEach(() => {
  setLang('fr');
  window.localStorage.clear();
  registerModelCvScreen((r, ctx) => mountModelCv(r, ctx));
});

afterEach(() => {
  for (const a of apps) a.destroy();
  for (const r of roots) r.remove();
  apps = [];
  roots = [];
  registerModelCvScreen(undefined);
  vi.restoreAllMocks();
});

describe('a11y: names and structure per screen', () => {
  it('input screen (empty)', () => {
    const root = mount();
    expectNamedControls(root, 'input');
    expectStructure(root, 'input');
  });

  it('running screen', async () => {
    const root = mount(neverEnds);
    type($(root, '#cv-text'), CV_TEXT);
    type($(root, '#offer-text'), OFFER);
    $<HTMLFormElement>(root, '#analyze-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(root.querySelector('.screen--running')).not.toBeNull();
    expectNamedControls(root, 'running');
    expectStructure(root, 'running');
  });

  it('running screen: the questions form', async () => {
    const root = mount(async (emit, ask) => {
      emit({ type: 'needs_answers', questions: [{ id: 'q1', question: 'Combien de personnes ?' }] });
      await ask([{ id: 'q1', question: 'Combien de personnes ?' }]);
    });
    type($(root, '#cv-text'), CV_TEXT);
    type($(root, '#offer-text'), OFFER);
    type($(root, '#api-key'), 'sk-ant-test');
    $<HTMLFormElement>(root, '#analyze-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(root.querySelector('#questions-form')).not.toBeNull();
    expectNamedControls(root, 'questions');
    expectStructure(root, 'questions');
  });

  it('results (partial, no key)', async () => {
    const root = await toResults(finishedScript(partial));
    expect(root.querySelector('.screen--results')).not.toBeNull();
    expectNamedControls(root, 'results partial');
    expectStructure(root, 'results partial');
  });

  it('results (full, own key)', async () => {
    const root = await toResults(finishedScript(full(72)), 'sk-ant-test');
    expect(root.querySelector('#edit-cv')).not.toBeNull();
    expectNamedControls(root, 'results full');
    expectStructure(root, 'results full');
  });

  it('editor', async () => {
    const root = await toResults(finishedScript(full(72)), 'sk-ant-test');
    $<HTMLButtonElement>(root, '#edit-cv').click();
    expect(root.querySelector('#cv-editor')).not.toBeNull();
    expectNamedControls(root, 'editor');
    expectStructure(root, 'editor');
  });

  it('model tab, without a key', () => {
    const root = mount();
    $<HTMLButtonElement>(root, '#tab-model').click();
    expect(root.querySelector('#mcv-form, #panel-model *')).not.toBeNull();
    expectNamedControls(root, 'model tab (no key)');
    expectStructure(root, 'model tab (no key)');
  });

  it('model tab, with a key', () => {
    const root = mount();
    type($(root, '#api-key'), 'sk-ant-test');
    $<HTMLButtonElement>(root, '#tab-model').click();
    expect(root.querySelector('#mcv-form')).not.toBeNull();
    expectNamedControls(root, 'model tab (key)');
    expectStructure(root, 'model tab (key)');
  });
});

describe('a11y: scene SVG', () => {
  it('every SVG is aria-hidden or carries an accessible name (itself or an ancestor)', async () => {
    const root = mount(neverEnds);
    type($(root, '#cv-text'), CV_TEXT);
    type($(root, '#offer-text'), OFFER);
    $<HTMLFormElement>(root, '#analyze-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    const svgs = Array.from(root.querySelectorAll('svg'));
    expect(svgs.length).toBeGreaterThan(0);
    for (const svg of svgs) {
      const hidden = svg.closest('[aria-hidden="true"]') !== null;
      const named = accessibleName(svg) !== '' || svg.closest('[role="region"][aria-label]') !== null;
      expect(hidden || named, `svg class="${svg.getAttribute('class')}" must be hidden or named`).toBe(true);
    }
    // Everything the scene shows is also announced through the single polite live region.
    expect(root.querySelector('.screen--running [aria-live="polite"]')).not.toBeNull();
  });

  it('decorative SVGs elsewhere are hidden too', () => {
    const root = mount();
    for (const svg of Array.from(root.querySelectorAll('svg'))) {
      expect(svg.closest('[aria-hidden="true"]') !== null || accessibleName(svg) !== '').toBe(true);
    }
  });
});

describe('a11y: keyboard order', () => {
  /** Tab order: positive tabindex first (forbidden here), then DOM order of focusables. */
  function tabOrder(root: HTMLElement): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>(CONTROLS + ', [tabindex]')).filter(
      (e) => e.tabIndex >= 0 && !e.hidden && !(e as HTMLButtonElement).disabled && e.closest('[hidden]') === null,
    );
  }

  it('reaches CV file, CV paste, offer, key and launch, in that order', () => {
    const root = mount();
    const order = tabOrder(root).map((e) => e.id);
    const want = ['cv-file', 'cv-text', 'offer-text', 'api-key', 'launch'];
    let last = -1;
    for (const id of want) {
      const at = order.indexOf(id);
      expect(at, `#${id} is reachable by keyboard`).toBeGreaterThan(-1);
      expect(at, `#${id} comes after the previous stop`).toBeGreaterThan(last);
      last = at;
    }
    // The drop zone is the visible label of the file input: Enter/Space on the input opens the picker.
    const drop = $(root, 'label.dropzone');
    expect(drop.getAttribute('for')).toBe('cv-file');
  });

  it('reaches the export button on the results screen and in the editor', async () => {
    const root = await toResults(finishedScript(full(72)), 'sk-ant-test');
    const exportOnResults = tabOrder(root).filter((e) => e.id === 'download-pdf' || /pdf/i.test(e.textContent ?? ''));
    expect(exportOnResults.length, 'results: export reachable').toBeGreaterThan(0);
    $<HTMLButtonElement>(root, '#edit-cv').click();
    const exportInEditor = tabOrder(root).filter((e) => e.id === 'download-pdf' || /pdf/i.test(e.textContent ?? ''));
    expect(exportInEditor.length, 'editor: export reachable').toBeGreaterThan(0);
  });

  it('the skip link targets the main landmark', () => {
    const root = mount();
    expect($(root, '.skip-link').getAttribute('href')).toBe('#main');
    expect($(root, 'main').id).toBe('main');
  });
});

describe('a11y: language and credit', () => {
  it('<html lang> follows the UI language when toggled', () => {
    const root = mount();
    expect(document.documentElement.lang).toBe('fr');
    $<HTMLButtonElement>(root, '[data-lang="en"]').click();
    expect(document.documentElement.lang).toBe('en');
    $<HTMLButtonElement>(root, '[data-lang="fr"]').click();
    expect(document.documentElement.lang).toBe('fr');
  });

  it('credits Alex Chen (@nocodealex) and Santiago Fernández de Valderrama, MIT in the footer, in both languages', () => {
    const root = mount();
    for (const l of ['fr', 'en'] as const) {
      $<HTMLButtonElement>(root, `[data-lang="${l}"]`).click();
      const footer = $(root, 'footer').textContent ?? '';
      expect(footer).toContain('Alex Chen (@nocodealex)');
      expect(footer).toContain('MIT');
      expect(footer).toContain('/hiring-panel');
      expect(footer).toContain('career-ops');
      expect(footer).toContain('Santiago Fernández de Valderrama');
    }
  });

  it('no dictionary promises "100 %" or "top 3"', () => {
    for (const dict of [fr, en] as Record<string, string>[]) {
      for (const [k, v] of Object.entries(dict)) {
        expect(v, k).not.toMatch(/100\s?%|top\s?3/i);
      }
    }
  });
});

describe('a11y: CV preview headings', () => {
  it('re-levels the CV headings for the screen but leaves the PDF export markup untouched', async () => {
    const { renderMarkdown, nestUnderPageHeading } = await import('../src/ui/markdown');
    const exported = renderMarkdown('# Jane\n## Expérience').outerHTML;
    expect(exported).not.toContain('aria-level');
    const shown = nestUnderPageHeading(renderMarkdown('# Jane\n## Expérience'));
    expect(shown.querySelector('h1')?.getAttribute('aria-level')).toBe('2');
    expect(shown.querySelector('h2')?.getAttribute('aria-level')).toBe('3');
  });
});
