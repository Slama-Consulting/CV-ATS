// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '../../src/ai/client';
import { ExtractError } from '../../src/core/extract';
import type { ScoreResult } from '../../src/core/score';
import { setLang } from '../../src/i18n';
import type { PipelineEvent, PipelineInput, Question } from '../../src/pipeline/pipeline';
import { AiError, type ExtractedDoc, type Finding } from '../../src/types';
import { createApp, registerModelCvScreen, type AppContext, type AppDeps } from '../../src/ui/app';
import { mountModelCv } from '../../src/ui/screens/modelcv';

const CV_TEXT =
  'Jane Doe\njane@example.com\nExpérience\nDéveloppeuse Python chez Acme 2019 - 2023\nCompétences : Python, SQL, Docker, tests automatisés.';
const OFFER_FR =
  "Nous recherchons un développeur Python pour rejoindre notre équipe. Vous serez en charge de la qualité et vous travaillerez avec les équipes produit sur Kubernetes et SQL.";

const partial = (total: number): ScoreResult => ({ total, kind: 'partial', parts: { ats: 20, keywords: 10 } });
const full = (total: number): ScoreResult => ({
  total,
  kind: 'full',
  parts: { ats: 20, keywords: 20, reviewers: total - 40 },
});

const findings: Finding[] = Array.from({ length: 7 }, (_, i) => ({
  quote: i === 0 ? '<img src=x onerror="alert(1)">' : `quote ${i}`,
  problem: `problem ${i}`,
  flaggedBy: i === 0 ? ['ats'] : ['Recruteur pressé (30 secondes)'],
  severity: 5,
}));

type Script = (
  emit: (e: PipelineEvent) => void,
  ask: (q: Question[]) => Promise<Record<string, string>>,
  input: PipelineInput,
) => Promise<void>;

function fakeClient(probe: () => Promise<void> = async () => {}): AiClient {
  return {
    complete: vi.fn(async () => ''),
    probe: vi.fn(probe),
    estimateCostEur: (chars: number, out: number) => (chars / 3.5 + out * 5) / 1e6,
  };
}

interface Harness {
  root: HTMLElement;
  deps: AppDeps;
  pipeline: ReturnType<typeof vi.fn>;
  scene: { handle: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> };
  exportPdf: ReturnType<typeof vi.fn>;
  confirm: ReturnType<typeof vi.fn>;
  app: { destroy(): void };
}

function finishedScript(before: ScoreResult, after: ScoreResult, cv: string, extra: PipelineEvent[] = []): Script {
  return async (emit) => {
    emit({ type: 'room_started', room: 'ats' });
    emit({ type: 'room_done', room: 'reportScore', result: { room: 'reportScore', verdict: 'scored', findings } });
    for (const e of extra) emit(e);
    emit({ type: 'finished', score: after, before, cv });
  };
}

let current: Harness | undefined;

function mount(opts: { script?: Script; extract?: AppDeps['extractDocument']; client?: AiClient } = {}): Harness {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const scene = { handle: vi.fn(), destroy: vi.fn() };
  const script = opts.script ?? finishedScript(partial(50), partial(50), '');
  const pipeline = vi.fn(async (input: PipelineInput, emit: (e: PipelineEvent) => void, ask: (q: Question[]) => Promise<Record<string, string>>) => {
    await script(emit, ask, input);
  });
  const exportPdf = vi.fn();
  const confirm = vi.fn(() => false);
  const client = opts.client ?? fakeClient();
  const deps: AppDeps = {
    createClient: vi.fn(() => client),
    runPipeline: pipeline as unknown as AppDeps['runPipeline'],
    extractDocument: opts.extract ?? (async () => ({ text: CV_TEXT, pages: 1, hasText: true })),
    mountScene: vi.fn(() => scene),
    loadModelFile: vi.fn(async () => ['data:image/jpeg;base64,P1']),
    exportPdf,
    confirm,
    storage: () => window.localStorage,
  };
  const app = createApp(root, deps);
  current = { root, deps, pipeline, scene, exportPdf, confirm, app };
  return current;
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

function check(el: HTMLInputElement, on: boolean): void {
  el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

async function pickFile(h: Harness, name = 'cv.pdf'): Promise<void> {
  const input = $<HTMLInputElement>(h.root, '#cv-file');
  const file = new File(['%PDF'], name, { type: name.endsWith('.pdf') ? 'application/pdf' : 'text/plain' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await flush();
}

function launch(h: Harness): void {
  $<HTMLFormElement>(h.root, '#analyze-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

async function fillAndRun(h: Harness, key = ''): Promise<void> {
  type($(h.root, '#cv-text'), CV_TEXT);
  type($(h.root, '#offer-text'), OFFER_FR);
  if (key) type($(h.root, '#api-key'), key);
  launch(h);
  await flush();
}

function showResults(h: Harness): void {
  $<HTMLButtonElement>(h.root, '#see-results').click();
}

beforeEach(() => {
  setLang('fr');
  window.localStorage.clear();
});

afterEach(() => {
  current?.app.destroy();
  current?.root.remove();
  current = undefined;
  registerModelCvScreen(undefined);
});

describe('input screen', () => {
  it('without a key the launch button stays enabled and says partial mode', () => {
    const h = mount();
    const btn = $<HTMLButtonElement>(h.root, '#launch');
    expect(btn.disabled).toBe(false);
    expect(btn.textContent).toMatch(/mode partiel/i);
    expect($(h.root, '#cost').textContent).toMatch(/gratuit/i);
    expect(h.root.textContent).toMatch(/Anthropic/);
  });

  it('with a key the launch button runs the full analysis and shows an estimated cost', () => {
    const h = mount();
    type($(h.root, '#api-key'), 'sk-ant-test');
    expect($(h.root, '#launch').textContent).toMatch(/Lancer l['’]analyse complète/);
    type($(h.root, '#cv-text'), CV_TEXT);
    type($(h.root, '#offer-text'), OFFER_FR);
    const cost = $(h.root, '#cost').textContent ?? '';
    expect(cost).toMatch(/estim/i);
    expect(cost).toMatch(/€/);
  });

  it('a non-remembered key leaves localStorage empty', () => {
    const h = mount();
    expect($<HTMLInputElement>(h.root, '#remember-key').checked).toBe(false);
    type($(h.root, '#api-key'), 'sk-ant-secret');
    expect(window.localStorage.length).toBe(0);
  });

  it('a remembered key is stored, and removed when unchecked', () => {
    const h = mount();
    type($(h.root, '#api-key'), 'sk-ant-secret');
    check($(h.root, '#remember-key'), true);
    expect(Object.values({ ...window.localStorage })).toContain('sk-ant-secret');
    check($(h.root, '#remember-key'), false);
    expect(window.localStorage.length).toBe(0);
  });

  it('restores a remembered key on load', () => {
    window.localStorage.setItem('cvpanel.apiKey', 'sk-ant-kept');
    const h = mount();
    expect($<HTMLInputElement>(h.root, '#api-key').value).toBe('sk-ant-kept');
    expect($<HTMLInputElement>(h.root, '#remember-key').checked).toBe(true);
  });

  it('survives a storage that throws', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const bad = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;
    const app = createApp(root, { storage: () => bad, mountScene: () => ({ handle() {}, destroy() {} }) });
    type($(root, '#api-key'), 'k');
    expect(() => check($(root, '#remember-key'), true)).not.toThrow();
    app.destroy();
    root.remove();
  });

  it('the key test shows the AiError kind message only', async () => {
    const h = mount({
      client: fakeClient(async () => {
        throw new AiError('invalid_key', 'secret server detail');
      }),
    });
    type($(h.root, '#api-key'), 'sk-bad');
    $<HTMLButtonElement>(h.root, '#test-key').click();
    await flush();
    const status = $(h.root, '#key-status').textContent ?? '';
    expect(status).toMatch(/clé/i);
    expect(status).not.toContain('secret server detail');
  });

  it('empty offer and title → form error, no pipeline call', async () => {
    const h = mount();
    type($(h.root, '#cv-text'), CV_TEXT);
    launch(h);
    await flush();
    expect($(h.root, '#form-error').textContent).not.toBe('');
    expect($(h.root, '#form-error').getAttribute('aria-live')).toBeTruthy();
    expect(h.pipeline).not.toHaveBeenCalled();
  });

  it('no CV → form error, no pipeline call', async () => {
    const h = mount();
    type($(h.root, '#offer-text'), OFFER_FR);
    launch(h);
    await flush();
    expect($(h.root, '#form-error').textContent).toMatch(/CV/);
    expect(h.pipeline).not.toHaveBeenCalled();
  });

  it('URL-only offer → asks for the posting text, no fetch, no pipeline call', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const h = mount();
    type($(h.root, '#cv-text'), CV_TEXT);
    type($(h.root, '#offer-text'), 'https://www.linkedin.com/jobs/view/123456');
    launch(h);
    await flush();
    expect($(h.root, '#form-error').textContent).toMatch(/coll/i);
    expect(h.pipeline).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('a link alone in the link field also asks for the posting text', async () => {
    const h = mount();
    type($(h.root, '#cv-text'), CV_TEXT);
    type($(h.root, '#offer-link'), 'https://jobs.example.com/42');
    launch(h);
    await flush();
    expect($(h.root, '#form-error').textContent).toMatch(/coll/i);
    expect(h.pipeline).not.toHaveBeenCalled();
  });

  it('too-long file → clear message', async () => {
    const h = mount({
      extract: async () => {
        throw new ExtractError('too_long', 14);
      },
    });
    await pickFile(h);
    expect($(h.root, '#cv-status').textContent).toMatch(/14/);
    expect($(h.root, '#cv-status').textContent).toMatch(/10/);
  });

  it('unsupported file → clear message', async () => {
    const h = mount({
      extract: async () => {
        throw new ExtractError('unsupported');
      },
    });
    await pickFile(h, 'cv.txt');
    expect($(h.root, '#cv-status').textContent).toMatch(/PDF/);
    expect($(h.root, '#cv-status').textContent).toMatch(/Word|DOCX/i);
  });

  it('scanned PDF → message; with a key, says pages cannot be read yet; never launches', async () => {
    const scanned: ExtractedDoc = { text: '', pages: 2, hasText: false, images: ['data:image/jpeg;base64,xx'] };
    const h = mount({ extract: async () => scanned });
    await pickFile(h);
    expect($(h.root, '#cv-status').textContent).toMatch(/scann|image/i);
    type($(h.root, '#api-key'), 'sk-ant-test');
    expect($(h.root, '#cv-status').textContent).toMatch(/pas encore/i);
    type($(h.root, '#offer-text'), OFFER_FR);
    launch(h);
    await flush();
    expect(h.pipeline).not.toHaveBeenCalled();
    expect($(h.root, '#form-error').textContent).not.toBe('');
  });

  it('a valid file is used for the analysis', async () => {
    const h = mount();
    await pickFile(h);
    expect($(h.root, '#cv-status').textContent).toMatch(/cv\.pdf/);
    type($(h.root, '#offer-text'), OFFER_FR);
    launch(h);
    await flush();
    expect(h.pipeline).toHaveBeenCalledTimes(1);
    expect((h.pipeline.mock.calls[0][0] as PipelineInput).cv.text).toBe(CV_TEXT);
  });

  it('language toggle updates the visible texts', () => {
    const h = mount();
    const frTitle = $(h.root, 'h1').textContent;
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($(h.root, '#launch').textContent).toMatch(/partial mode/i);
    expect($(h.root, 'h1').textContent).not.toBe(frTitle);
    expect(document.documentElement.lang).toBe('en');
    $<HTMLButtonElement>(h.root, '[data-lang="fr"]').click();
    expect($(h.root, '#launch').textContent).toMatch(/mode partiel/i);
  });

  it('language toggle keeps what the user typed', () => {
    const h = mount();
    type($(h.root, '#offer-text'), OFFER_FR);
    type($(h.root, '#api-key'), 'sk-ant-x');
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($<HTMLTextAreaElement>(h.root, '#offer-text').value).toBe(OFFER_FR);
    expect($<HTMLInputElement>(h.root, '#api-key').value).toBe('sk-ant-x');
  });

  it('output language defaults to the offer language, else the UI language', () => {
    const h = mount();
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($<HTMLSelectElement>(h.root, '#out-lang').value).toBe('en');
    type($(h.root, '#offer-text'), OFFER_FR);
    expect($<HTMLSelectElement>(h.root, '#out-lang').value).toBe('fr');
  });
});

describe('running screen', () => {
  it('runs the pipeline with minRoomMs 1500 and forwards events to the scene', async () => {
    const h = mount();
    await fillAndRun(h);
    expect(h.pipeline).toHaveBeenCalledTimes(1);
    const input = h.pipeline.mock.calls[0][0] as PipelineInput;
    expect(input.minRoomMs).toBe(1500);
    expect(input.client).toBeUndefined();
    expect(input.outLang).toBe('fr');
    expect(input.uiLang).toBe('fr');
    expect(input.offer.text).toContain('Python');
    expect(h.deps.mountScene).toHaveBeenCalled();
    expect(h.scene.handle).toHaveBeenCalled();
  });

  it('passes a client when a key is set', async () => {
    const h = mount();
    await fillAndRun(h, 'sk-ant-test');
    expect(h.deps.createClient).toHaveBeenCalledWith('sk-ant-test');
    expect((h.pipeline.mock.calls[0][0] as PipelineInput).client).toBeDefined();
  });

  it('a short single-line offer is sent as a job title', async () => {
    const h = mount();
    type($(h.root, '#cv-text'), CV_TEXT);
    type($(h.root, '#offer-text'), 'Data analyst');
    launch(h);
    await flush();
    const input = h.pipeline.mock.calls[0][0] as PipelineInput;
    expect(input.offer.title).toBe('Data analyst');
    expect(input.offer.text).toBe('');
  });

  it('askUser renders an accessible questions form and resolves with answers', async () => {
    let answers: Record<string, string> | undefined;
    const h = mount({
      script: async (emit, ask) => {
        const qs = [
          { id: 'q1', question: 'Combien de personnes ?' },
          { id: 'q2', question: '<b>Quelle année ?</b>' },
        ];
        emit({ type: 'needs_answers', questions: qs });
        answers = await ask(qs);
        emit({ type: 'finished', score: full(70), before: full(60), cv: '# Jane' });
      },
    });
    await fillAndRun(h, 'sk-ant-test');
    const form = $<HTMLFormElement>(h.root, '#questions-form');
    const inputs = form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
    expect(inputs).toHaveLength(2);
    for (const i of Array.from(inputs)) {
      expect(form.querySelector(`label[for="${i.id}"]`)).not.toBeNull();
    }
    expect(form.querySelector('b')).toBeNull();
    expect(form.textContent).toContain('<b>Quelle année ?</b>');
    type(inputs[0], '5');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(answers).toEqual({ q1: '5' });
    expect(h.root.querySelector('#questions-form')).toBeNull();
  });

  it('Skip resolves with no answers', async () => {
    let answers: Record<string, string> | undefined;
    const h = mount({
      script: async (_emit, ask) => {
        answers = await ask([{ id: 'q1', question: 'Q ?' }]);
      },
    });
    await fillAndRun(h, 'sk-ant-test');
    type($(h.root, '#questions-form input, #questions-form textarea'), 'ignored');
    $<HTMLButtonElement>(h.root, '#questions-skip').click();
    await flush();
    expect(answers).toEqual({});
  });
});

describe('results screen', () => {
  it('contains the honesty notice and moves focus to its heading', async () => {
    const h = mount();
    await fillAndRun(h);
    showResults(h);
    // Partial run (no key, no model): the local-heuristics variant (M-2), still "pas une garantie".
    expect($(h.root, '#honesty').textContent).toMatch(/pas une garantie/);
    const heading = $(h.root, '#results-heading');
    expect(document.activeElement).toBe(heading);
  });

  it('partial run: no Edit button, explains why, still shows score, worst five findings and chips', async () => {
    const h = mount();
    await fillAndRun(h);
    showResults(h);
    expect(h.root.querySelector('#edit-cv')).toBeNull();
    expect($(h.root, '#writer-note').textContent).toMatch(/partiel|clé/i);
    expect(h.root.textContent).toMatch(/50/);
    expect(h.root.textContent).toMatch(/partiel/i);
    const items = h.root.querySelectorAll('#findings > li');
    expect(items).toHaveLength(5);
    expect(h.root.querySelector('#findings img')).toBeNull();
    expect(items[0].textContent).toContain('<img src=x onerror="alert(1)">');
    // Missing keywords come from display labels (accents kept), not keys.
    const chips = Array.from(h.root.querySelectorAll('#missing-keywords li')).map((c) => c.textContent);
    expect(chips.length).toBeGreaterThan(0);
    expect(chips.join(' ')).toMatch(/Kubernetes/);
  });

  it('writer failure: no Edit button, says the writer failed', async () => {
    const h = mount({
      script: finishedScript(full(60), full(60), '', [
        { type: 'room_error', room: 'writer', error: new AiError('rate_limit') },
      ]),
    });
    await fillAndRun(h, 'sk-ant-test');
    showResults(h);
    expect(h.root.querySelector('#edit-cv')).toBeNull();
    expect($(h.root, '#writer-note').textContent).toMatch(/rédacteur|réécriture/i);
  });

  it('shows a not-comparable note when kinds differ', async () => {
    const h = mount({ script: finishedScript(partial(40), full(72), '# Jane') });
    await fillAndRun(h, 'sk-ant-test');
    showResults(h);
    expect(h.root.querySelector('#not-comparable')).not.toBeNull();
    expect(h.root.textContent).toMatch(/72/);
    expect(h.root.textContent).toMatch(/40/);
  });

  it('no not-comparable note when kinds match', async () => {
    const h = mount({ script: finishedScript(full(55), full(72), '# Jane') });
    await fillAndRun(h, 'sk-ant-test');
    showResults(h);
    expect(h.root.querySelector('#not-comparable')).toBeNull();
    expect(h.root.querySelector('#edit-cv')).not.toBeNull();
  });

  it('start over returns to the input screen', async () => {
    const h = mount();
    await fillAndRun(h);
    showResults(h);
    $<HTMLButtonElement>(h.root, '#start-over').click();
    expect(h.root.querySelector('#analyze-form')).not.toBeNull();
  });

  it('results texts follow the language toggle', async () => {
    const h = mount();
    await fillAndRun(h);
    showResults(h);
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect(h.root.textContent).toMatch(/not a guarantee/);
  });
});

describe('editor screen', () => {
  const CV = '# Jane Doe\n- Led [À COMPLÉTER : taille de l’équipe] people\n- **Python**';

  async function openEditor(): Promise<Harness> {
    const h = mount({ script: finishedScript(full(55), full(72), CV) });
    await fillAndRun(h, 'sk-ant-test');
    showResults(h);
    $<HTMLButtonElement>(h.root, '#edit-cv').click();
    return h;
  }

  it('shows the Markdown, a live preview and the placeholder count', async () => {
    const h = await openEditor();
    expect($<HTMLTextAreaElement>(h.root, '#cv-editor').value).toBe(CV);
    expect($(h.root, '#cv-preview h1').textContent).toBe('Jane Doe');
    expect(h.root.querySelectorAll('#cv-preview mark')).toHaveLength(1);
    expect($(h.root, '#todo-count').textContent).toMatch(/1/);
    type($(h.root, '#cv-editor'), '# Jane Doe\n- Led 4 people');
    expect($(h.root, '#todo-count').textContent).toMatch(/0/);
    expect(h.root.querySelectorAll('#cv-preview mark')).toHaveLength(0);
  });

  it('export is blocked by a confirm while placeholders remain', async () => {
    const h = await openEditor();
    h.confirm.mockReturnValue(false);
    $<HTMLButtonElement>(h.root, '#download-pdf').click();
    expect(h.confirm).toHaveBeenCalledTimes(1);
    expect(h.exportPdf).not.toHaveBeenCalled();
    h.confirm.mockReturnValue(true);
    $<HTMLButtonElement>(h.root, '#download-pdf').click();
    expect(h.exportPdf).toHaveBeenCalledTimes(1);
  });

  it('exports without confirm when no placeholder remains', async () => {
    const h = await openEditor();
    type($(h.root, '#cv-editor'), '# Jane Doe\n- Led 4 people');
    $<HTMLButtonElement>(h.root, '#download-pdf').click();
    expect(h.confirm).not.toHaveBeenCalled();
    expect(h.exportPdf).toHaveBeenCalledTimes(1);
    const html = h.exportPdf.mock.calls[0][0] as string;
    expect(html).toContain('Jane Doe');
  });

  it('keeps edits when going back to results and returning', async () => {
    const h = await openEditor();
    type($(h.root, '#cv-editor'), '# Edited');
    $<HTMLButtonElement>(h.root, '#back-to-results').click();
    $<HTMLButtonElement>(h.root, '#edit-cv').click();
    expect($<HTMLTextAreaElement>(h.root, '#cv-editor').value).toBe('# Edited');
  });
});

describe('model CV tab', () => {
  it('shows a coming-soon note until a screen is registered', () => {
    const h = mount();
    $<HTMLButtonElement>(h.root, '#tab-model').click();
    expect($(h.root, '#panel-model').textContent).toMatch(/bientôt/i);
    expect($(h.root, '#tab-model').getAttribute('aria-selected')).toBe('true');
  });

  it('mounts the registered screen with an AppContext', () => {
    const mountFn = vi.fn((root: HTMLElement, _ctx: AppContext) => {
      const p = document.createElement('p');
      p.textContent = 'model screen';
      root.appendChild(p);
    });
    registerModelCvScreen(mountFn);
    const h = mount();
    type($(h.root, '#api-key'), 'sk-ant-test');
    $<HTMLButtonElement>(h.root, '#tab-model').click();
    expect($(h.root, '#panel-model').textContent).toContain('model screen');
    const ctx = mountFn.mock.calls[0][1];
    expect(ctx.getUiLang()).toBe('fr');
    expect(ctx.getClient()).toBeDefined();
    expect(['fr', 'en']).toContain(ctx.getOutLang());
  });

  it('calls the screen cleanup when leaving the tab, and remounts on return', () => {
    const cleanup = vi.fn();
    const mountFn = vi.fn((root: HTMLElement) => {
      root.appendChild(document.createElement('p'));
      return cleanup;
    });
    registerModelCvScreen(mountFn);
    const h = mount();
    $<HTMLButtonElement>(h.root, '#tab-model').click();
    expect(mountFn).toHaveBeenCalledTimes(1);
    $<HTMLButtonElement>(h.root, '#tab-analyze').click();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect($(h.root, '#panel-model').childNodes).toHaveLength(0);
    $<HTMLButtonElement>(h.root, '#tab-model').click();
    expect(mountFn).toHaveBeenCalledTimes(2);
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('calls the cleanup before remounting on a language switch, and on destroy', () => {
    const cleanup = vi.fn();
    const mountFn = vi.fn((root: HTMLElement) => {
      root.appendChild(document.createElement('p'));
      return cleanup;
    });
    registerModelCvScreen(mountFn);
    const h = mount();
    $<HTMLButtonElement>(h.root, '#tab-model').click();
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(mountFn).toHaveBeenCalledTimes(2);
    expect(cleanup.mock.invocationCallOrder[0]).toBeLessThan(mountFn.mock.invocationCallOrder[1]);
    h.app.destroy();
    expect(cleanup).toHaveBeenCalledTimes(2);
  });

  it('accepts a mount without cleanup (contract stays optional)', () => {
    registerModelCvScreen((root) => {
      root.appendChild(document.createElement('p'));
    });
    const h = mount();
    $<HTMLButtonElement>(h.root, '#tab-model').click();
    expect(() => $<HTMLButtonElement>(h.root, '#tab-analyze').click()).not.toThrow();
  });

  it('the real model screen keeps its inputs across a language switch', () => {
    registerModelCvScreen(mountModelCv);
    const h = mount();
    $<HTMLButtonElement>(h.root, '#tab-model').click();
    type($(h.root, '#mcv-text'), CV_TEXT);
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($<HTMLTextAreaElement>(h.root, '#mcv-text').value).toBe(CV_TEXT);
    expect(h.root.querySelectorAll('#mcv-form')).toHaveLength(1);
    expect($(h.root, '#mcv-form').textContent).toMatch(/model/i);
  });
});

describe('footer', () => {
  it('credits hiring-panel and career-ops and states the privacy line', () => {
    const h = mount();
    const footer = $(h.root, 'footer');
    expect(footer.textContent).toMatch(/hiring-panel/);
    expect(footer.textContent).toMatch(/Alex Chen/);
    expect(footer.textContent).toMatch(/career-ops/);
    expect(footer.textContent).toMatch(/Santiago Fernández de Valderrama/);
    expect(footer.textContent).toMatch(/MIT/);
  });
});

describe('stabilization: file input', () => {
  function bigFile(): File {
    const file = new File(['%PDF'], 'huge.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'size', { value: 16 * 1024 * 1024 });
    return file;
  }

  async function pick(h: Harness, file: File): Promise<void> {
    const input = $<HTMLInputElement>(h.root, '#cv-file');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
  }

  it('F1: a CV file over 15 MB is rejected before any reading, with a localized message', async () => {
    const extract = vi.fn(async () => ({ text: CV_TEXT, pages: 1, hasText: true }));
    const h = mount({ extract });
    await pick(h, bigFile());
    expect(extract).not.toHaveBeenCalled();
    expect($(h.root, '#cv-status').textContent).toMatch(/15\s?Mo/);
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($(h.root, '#cv-status').textContent).toMatch(/15\s?MB/);
  });

  it('F1: while a file is being read, pasted text wins and Cancel is offered', async () => {
    const h = mount({ extract: () => new Promise<ExtractedDoc>(() => {}) });
    await pickFile(h);
    const cancel = $<HTMLButtonElement>(h.root, '#cv-remove');
    expect(cancel.hidden).toBe(false);
    expect(cancel.textContent).toMatch(/annuler/i);
    type($(h.root, '#cv-text'), CV_TEXT);
    type($(h.root, '#offer-text'), OFFER_FR);
    launch(h);
    await flush();
    expect(h.pipeline).toHaveBeenCalledTimes(1);
    expect((h.pipeline.mock.calls[0][0] as PipelineInput).cv.text).toContain('Jane Doe');
  });

  it('F1: Cancel during reading drops the file and ignores the late result', async () => {
    let finish!: (d: ExtractedDoc) => void;
    const h = mount({ extract: () => new Promise<ExtractedDoc>((r) => (finish = r)) });
    await pickFile(h);
    $<HTMLButtonElement>(h.root, '#cv-remove').click();
    expect($(h.root, '#cv-status').textContent).toBe('');
    finish({ text: CV_TEXT, pages: 1, hasText: true });
    await flush();
    expect($(h.root, '#cv-status').textContent).toBe('');
  });

  it('F2: the form error clears when the file read finishes', async () => {
    let finish!: (d: ExtractedDoc) => void;
    const h = mount({ extract: () => new Promise<ExtractedDoc>((r) => (finish = r)) });
    await pickFile(h);
    type($(h.root, '#offer-text'), OFFER_FR);
    launch(h);
    await flush();
    expect($(h.root, '#form-error').textContent).not.toBe('');
    finish({ text: CV_TEXT, pages: 1, hasText: true });
    await flush();
    expect($(h.root, '#form-error').textContent).toBe('');
  });

  it('F2: the form error clears when the user edits the offer', async () => {
    const h = mount();
    type($(h.root, '#cv-text'), CV_TEXT);
    launch(h);
    await flush();
    expect($(h.root, '#form-error').textContent).not.toBe('');
    type($(h.root, '#offer-text'), OFFER_FR);
    expect($(h.root, '#form-error').textContent).toBe('');
  });

  it('F6: images of a scanned CV are not kept in memory', async () => {
    const { loadCvFile } = await import('../../src/ui/cvInput');
    const scanned: ExtractedDoc = { text: '', pages: 2, hasText: false, images: ['data:image/jpeg;base64,xx'] };
    const s = await loadCvFile(new File(['x'], 'scan.pdf'), async () => scanned);
    expect(s.status).toBe('ok');
    expect(s.doc && 'images' in s.doc).toBe(false);
  });

  it('F1: loadCvFile (shared by both tabs) refuses an oversize file without extracting', async () => {
    const { loadCvFile } = await import('../../src/ui/cvInput');
    const extract = vi.fn(async () => ({ text: CV_TEXT, pages: 1, hasText: true }));
    const s = await loadCvFile(bigFile(), extract);
    expect(s).toMatchObject({ status: 'error', error: 'too_big' });
    expect(extract).not.toHaveBeenCalled();
  });
});

describe('stabilization: form', () => {
  it('F3: Enter in the API key or link field never submits the form', () => {
    const h = mount();
    type($(h.root, '#cv-text'), CV_TEXT);
    type($(h.root, '#offer-text'), OFFER_FR);
    for (const sel of ['#api-key', '#offer-link', '#remember-key', '#out-lang']) {
      const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      $(h.root, sel).dispatchEvent(ev);
      expect(ev.defaultPrevented, sel).toBe(true);
    }
    // Enter elsewhere (the offer textarea) is left alone.
    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    $(h.root, '#offer-text').dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    // …and so is Enter on a button (Launch, Test key).
    const onButton = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    $(h.root, '#test-key').dispatchEvent(onButton);
    expect(onButton.defaultPrevented).toBe(false);
    expect(h.pipeline).not.toHaveBeenCalled();
  });

  for (const pasted of [
    'indeed.fr/emploi/123',
    'www.welcometothejungle.com/fr/jobs/42',
    'https://jobs.example.com/42 Développeur Python senior',
    'Offre : jobs.example.org/view?id=9',
  ]) {
    it(`F4: "${pasted}" is treated as a link → asks for the posting text`, async () => {
      const h = mount();
      type($(h.root, '#cv-text'), CV_TEXT);
      type($(h.root, '#offer-text'), pasted);
      launch(h);
      await flush();
      expect($(h.root, '#form-error').textContent).toMatch(/coll/i);
      expect(h.pipeline).not.toHaveBeenCalled();
    });
  }

  for (const title of ['Développeur Node.js / ASP.NET', 'Développeur Node.js/React', 'Dev vb.net socket.io']) {
    it(`F4: the job title "${title}" (dotted tool names) is not a link`, async () => {
      const h = mount();
      type($(h.root, '#cv-text'), CV_TEXT);
      type($(h.root, '#offer-text'), title);
      launch(h);
      await flush();
      expect(h.pipeline).toHaveBeenCalledTimes(1);
    });
  }

  it('F7: the cost line only changes its text when the value changes', async () => {
    const h = mount();
    type($(h.root, '#api-key'), 'sk-ant-x');
    type($(h.root, '#cv-text'), CV_TEXT);
    const cost = $(h.root, '#cost');
    const records: MutationRecord[] = [];
    const mo = new MutationObserver((r) => records.push(...r));
    mo.observe(cost, { childList: true, characterData: true, subtree: true });
    type($(h.root, '#offer-link'), 'a');
    type($(h.root, '#offer-link'), 'ab');
    await flush();
    expect(records).toHaveLength(0);
    mo.disconnect();
  });

  it('F11: a double click on Launch starts one pipeline only', async () => {
    const h = mount();
    type($(h.root, '#cv-text'), CV_TEXT);
    type($(h.root, '#offer-text'), OFFER_FR);
    const form = $<HTMLFormElement>(h.root, '#analyze-form');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(h.pipeline).toHaveBeenCalledTimes(1);
  });

  it('F11: switching language mid-run does not crash and relabels the questions form', async () => {
    const h = mount({
      script: async (emit, ask) => {
        emit({ type: 'needs_answers', questions: [{ id: 'q1', question: 'Q ?' }] });
        await ask([{ id: 'q1', question: 'Q ?' }]);
        emit({ type: 'finished', score: full(70), before: full(60), cv: '# Jane' });
      },
    });
    await fillAndRun(h, 'sk-ant-test');
    const frTitle = $(h.root, '#questions-title').textContent;
    const frSkip = $(h.root, '#questions-skip').textContent;
    expect(() => $<HTMLButtonElement>(h.root, '[data-lang="en"]').click()).not.toThrow();
    expect($(h.root, '#questions-title').textContent).not.toBe(frTitle);
    expect($(h.root, '#questions-skip').textContent).not.toBe(frSkip);
    expect($(h.root, '#questions-form label').textContent).toBe('Q ?');
    $<HTMLButtonElement>(h.root, '#questions-skip').click();
    await flush();
    expect(h.root.querySelector('#see-results')).not.toBeNull();
  });
});

describe('stabilization: page-level drop guard', () => {
  function drag(type: string, types: string[]): Event {
    const ev = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: { types, files: [] } });
    return ev;
  }

  it('F8: a text drag/drop (e.g. into a textarea) is left alone', () => {
    const h = mount();
    const area = $(h.root, '#offer-text');
    for (const type of ['dragover', 'drop']) {
      const ev = drag(type, ['text/plain']);
      area.dispatchEvent(ev);
      expect(ev.defaultPrevented, type).toBe(false);
    }
  });

  it('F8: a file dropped outside the dropzone does not navigate away; restored on destroy', () => {
    const h = mount();
    for (const type of ['dragover', 'drop']) {
      const ev = drag(type, ['Files']);
      document.body.dispatchEvent(ev);
      expect(ev.defaultPrevented, type).toBe(true);
    }
    h.app.destroy();
    for (const type of ['dragover', 'drop']) {
      const ev = drag(type, ['Files']);
      document.body.dispatchEvent(ev);
      expect(ev.defaultPrevented, type).toBe(false);
    }
    current = undefined;
    h.root.remove();
  });
});

describe('stabilization: results and editor', () => {
  it('F7: a NaN total never renders "NaN"', async () => {
    const nan: ScoreResult = { total: Number.NaN, kind: 'partial', parts: { ats: Number.NaN, keywords: 0 } };
    const h = mount({ script: finishedScript(nan, nan, '') });
    await fillAndRun(h);
    showResults(h);
    expect(h.root.textContent).not.toMatch(/NaN/);
    for (const el of Array.from(h.root.querySelectorAll('[aria-label]'))) {
      expect(el.getAttribute('aria-label')).not.toMatch(/NaN/);
    }
    expect($(h.root, '.gauge__num').textContent).toBe('0');
  });

  it('F7: the placeholder count only changes its text when the count changes', async () => {
    const CV = '# Jane Doe\n- Led [À COMPLÉTER : taille] people';
    const h = mount({ script: finishedScript(full(55), full(72), CV) });
    await fillAndRun(h, 'sk-ant-test');
    showResults(h);
    $<HTMLButtonElement>(h.root, '#edit-cv').click();
    const count = $(h.root, '#todo-count');
    const records: MutationRecord[] = [];
    const mo = new MutationObserver((r) => records.push(...r));
    mo.observe(count, { childList: true, characterData: true, subtree: true });
    type($<HTMLTextAreaElement>(h.root, '#cv-editor'), `${CV}\n- Python`);
    await flush();
    expect(records).toHaveLength(0);
    type($<HTMLTextAreaElement>(h.root, '#cv-editor'), '# Jane Doe');
    await flush();
    expect(records.length).toBeGreaterThan(0);
    mo.disconnect();
  });
});

describe('I-2: cancel a running analysis', () => {
  const hang: Script = () => new Promise<void>(() => {});

  it('the running screen has a visible Cancel button that restores the input screen with the inputs kept', async () => {
    const h = mount({ script: hang });
    await fillAndRun(h, 'sk-ant-test');
    const cancel = $<HTMLButtonElement>(h.root, '#cancel-run');
    expect(cancel.textContent).toBe('Annuler');
    expect(cancel.hidden).toBe(false);
    cancel.click();
    await flush();
    expect(h.root.querySelector('#analyze-form')).not.toBeNull();
    expect($<HTMLTextAreaElement>(h.root, '#cv-text').value).toBe(CV_TEXT);
    expect($<HTMLTextAreaElement>(h.root, '#offer-text').value).toBe(OFFER_FR);
    expect(h.scene.destroy).toHaveBeenCalled();
  });

  it('Cancel aborts the signal given to the pipeline; a new run gets a fresh signal', async () => {
    const h = mount({ script: hang });
    await fillAndRun(h, 'sk-ant-test');
    const first = (h.pipeline.mock.calls[0][0] as PipelineInput).signal!;
    expect(first.aborted).toBe(false);
    $<HTMLButtonElement>(h.root, '#cancel-run').click();
    expect(first.aborted).toBe(true);
    launch(h);
    await flush();
    const second = (h.pipeline.mock.calls[1][0] as PipelineInput).signal!;
    expect(second).not.toBe(first);
    expect(second.aborted).toBe(false);
  });

  it('the Cancel label follows the language switch', async () => {
    const h = mount({ script: hang });
    await fillAndRun(h);
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($(h.root, '#cancel-run').textContent).toBe('Cancel');
  });

  it('a scene that fails to mount shows the failure panel with Start over (M-7)', async () => {
    const h = mount({ script: hang });
    (h.deps.mountScene as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('no WebGL / SVG');
    });
    await fillAndRun(h);
    expect($(h.root, '[role="alert"]').textContent).toContain('L’analyse s’est interrompue');
    $<HTMLButtonElement>(h.root, '#start-over').click();
    await flush();
    expect(h.root.querySelector('#analyze-form')).not.toBeNull();
    expect(h.pipeline).not.toHaveBeenCalled();
  });
});

describe('M-2: honesty line matches what actually ran', () => {
  it('partial mode: local heuristics, not language models', async () => {
    const h = mount();
    await fillAndRun(h);
    showResults(h);
    const line = $(h.root, '#honesty').textContent ?? '';
    expect(line).toMatch(/heuristiques locales, pas une garantie/);
    expect(line).not.toMatch(/modèles de langage/);
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($(h.root, '#honesty').textContent).toMatch(/local heuristics, not a guarantee/);
  });

  it('with a key: language models, not a guarantee', async () => {
    const h = mount({ script: finishedScript(full(55), full(72), '# Jane') });
    await fillAndRun(h, 'sk-ant-test');
    showResults(h);
    expect($(h.root, '#honesty').textContent).toMatch(/avis de modèles de langage, pas une garantie/);
  });
});

describe('M-11: rewritten CV preview on the results screen', () => {
  const CV = ['# Jane Doe', '## Expérience', '- <script>alert(1)</script> Développeuse [À COMPLÉTER : années] ans'].join('\n');

  it('shows a read-only preview card with an Edit button when a CV was rewritten', async () => {
    const h = mount({ script: finishedScript(full(55), full(72), CV) });
    await fillAndRun(h, 'sk-ant-test');
    showResults(h);
    const card = $(h.root, '#cv-result');
    const sheet = $(card, '.cv-sheet');
    expect(sheet.querySelector('script')).toBeNull();
    expect(sheet.textContent).toContain('<script>alert(1)</script>');
    expect(sheet.querySelector('mark.md-todo')).not.toBeNull();
    expect(sheet.querySelector('h1')?.getAttribute('aria-level')).toBe('2');
    expect(card.querySelector('textarea, [contenteditable]')).toBeNull();
    $<HTMLButtonElement>(card, '#preview-edit').click();
    expect(h.root.querySelector('#cv-editor')).not.toBeNull();
  });

  it('no preview card without a rewritten CV', async () => {
    const h = mount();
    await fillAndRun(h);
    showResults(h);
    expect(h.root.querySelector('#cv-result')).toBeNull();
  });
});

describe('M-8: the cost estimate counts the retries and says "up to"', () => {
  it('counts the rewrite retry and the truncation retry, sized from the CV length', async () => {
    const { estimateAnalysisCostEur } = await import('../../src/ui/app');
    const seen: Array<[number, number]> = [];
    const client = { ...fakeClient(), estimateCostEur: (c: number, o: number) => (seen.push([c, o]), 0) };
    estimateAnalysisCostEur(client, 1500, 1000);
    estimateAnalysisCostEur(client, 15000, 1000);
    // 6 review calls x 1500 + questions 1000 + 2 rewrite passes x (4000 + 6000 after a truncation)
    expect(seen[0][1]).toBe(6 * 1500 + 1000 + 2 * (4000 + 6000));
    expect(seen[1][1]).toBeGreaterThan(seen[0][1]);
    expect(seen[1][0]).toBeGreaterThan(seen[0][0]);
  });

  it('the cost line says "jusqu’à" / "up to"', () => {
    const h = mount();
    type($(h.root, '#cv-text'), CV_TEXT);
    type($(h.root, '#offer-text'), OFFER_FR);
    type($(h.root, '#api-key'), 'sk-ant-test');
    expect($(h.root, '#cost').textContent).toMatch(/jusqu’à/);
    $<HTMLButtonElement>(h.root, '[data-lang="en"]').click();
    expect($(h.root, '#cost').textContent).toMatch(/up to/);
  });
});
