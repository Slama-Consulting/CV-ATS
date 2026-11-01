// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient } from '../../src/ai/client';
import { BUILTIN_MODELS } from '../../src/ai/builtinModels';
import { estimateModelCostEur, type ModelStyle } from '../../src/ai/modelCv';
import { ModelFileError } from '../../src/core/modelFile';
import { setLang } from '../../src/i18n';
import { AiError, type ExtractedDoc, type Lang } from '../../src/types';
import type { AppContext } from '../../src/ui/app';
import { formatEur } from '../../src/ui/cvInput';
import { mountModelCv, type ModelCvDeps } from '../../src/ui/screens/modelcv';

const CV_TEXT = 'Jane Doe\njane@example.com\nCompétences\nPython, SQL\nExpérience\nDéveloppeuse Python chez Acme 2019 - 2023';
const UPLOADED: ModelStyle = {
  columns: 2,
  palette: ['#5b2a86', '#c9b3dd', '#f4eef9'],
  fonts: { heading: 'display', body: 'sans' },
  sectionOrder: ['Compétences', 'Expérience'],
  tone: 'concis',
  maxWords: 400,
};

function fakeClient(): AiClient {
  return {
    complete: vi.fn(async () => ''),
    probe: vi.fn(async () => {}),
    estimateCostEur: (chars: number, out: number) => (chars / 3.5 + out * 5) / 1e6,
  };
}

interface Harness {
  root: HTMLElement;
  ctx: AppContext;
  deps: { analyzeModel: ReturnType<typeof vi.fn>; restructureCv: ReturnType<typeof vi.fn> };
  exportPdf: ReturnType<typeof vi.fn>;
  confirm: ReturnType<typeof vi.fn>;
  loadModelFile: ReturnType<typeof vi.fn>;
  cleanup: (() => void) | void;
}

let current: Harness | undefined;

function makeCtx(client: AiClient | undefined, over: Partial<AppContext> = {}) {
  const exportPdf = vi.fn();
  const confirm = vi.fn(() => false);
  const loadModelFile = vi.fn(async () => ['data:image/jpeg;base64,P1', 'data:image/jpeg;base64,P2']);
  const ctx: AppContext = {
    getClient: () => client,
    getUiLang: () => 'fr' as Lang,
    getOutLang: () => 'fr' as Lang,
    extractDocument: async (): Promise<ExtractedDoc> => ({ text: CV_TEXT, pages: 1, hasText: true }),
    loadModelFile,
    exportPdf,
    confirm,
    ...over,
  };
  return { ctx, exportPdf, confirm, loadModelFile };
}

function mount(client?: AiClient, opts: { deps?: Partial<ModelCvDeps>; ctx?: Partial<AppContext> } = {}): Harness {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const { ctx, exportPdf, confirm, loadModelFile } = makeCtx(client, opts.ctx);
  const deps = {
    analyzeModel: vi.fn(async () => UPLOADED),
    restructureCv: vi.fn(async () => '# Jane Doe\n## Compétences\n- Python, SQL\n## Expérience\n- [À COMPLÉTER : résultat chiffré]'),
    ...opts.deps,
  } as Harness['deps'];
  const cleanup = mountModelCv(root, ctx, deps as unknown as ModelCvDeps);
  current = { root, ctx, deps, exportPdf, confirm, loadModelFile: (ctx.loadModelFile as ReturnType<typeof vi.fn>) ?? loadModelFile, cleanup };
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

function choose(root: HTMLElement, id: string): void {
  const r = $<HTMLInputElement>(root, `#mcv-model-${id}`);
  r.checked = true;
  r.dispatchEvent(new Event('change', { bubbles: true }));
}

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

async function uploadModel(h: Harness, name = 'model.pdf'): Promise<void> {
  choose(h.root, 'upload');
  const input = $<HTMLInputElement>(h.root, '#mcv-model-file');
  Object.defineProperty(input, 'files', { value: [new File(['x'], name)], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await flush();
}

function run(h: Harness): void {
  $<HTMLFormElement>(h.root, '#mcv-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

beforeEach(() => setLang('fr'));

afterEach(() => {
  if (typeof current?.cleanup === 'function') current.cleanup();
  current?.root.remove();
  current = undefined;
});

describe('model CV screen without a key', () => {
  it('offers only the built-in models, no upload', () => {
    const h = mount(undefined);
    const radios = h.root.querySelectorAll<HTMLInputElement>('input[name="mcv-model"]');
    expect(radios.length).toBe(BUILTIN_MODELS.length);
    expect(h.root.querySelector('#mcv-model-upload')).toBeNull();
    expect(h.root.querySelector('#mcv-model-file')).toBeNull();
    expect($(h.root, '#mcv-key-note').textContent).toMatch(/clé/);
    expect(h.root.textContent).toContain('Classique 1 colonne');
    expect($(h.root, '#mcv-cost').textContent).toMatch(/Gratuit/);
  });

  it('applies a built-in model locally: no AI call, analyzeModel never called', async () => {
    const h = mount(undefined);
    type($(h.root, '#mcv-text'), CV_TEXT);
    run(h);
    await flush();
    expect(h.deps.analyzeModel).not.toHaveBeenCalled();
    expect(h.deps.restructureCv).not.toHaveBeenCalled();
    const preview = $(h.root, '#mcv-preview');
    expect(preview.textContent).toContain('Jane Doe');
    expect(preview.dataset.columns).toBe(String(BUILTIN_MODELS[0].style.columns));
    expect($<HTMLTextAreaElement>(h.root, '#mcv-editor').value.startsWith('# Jane Doe')).toBe(true);
    expect($(h.root, '#mcv-result').textContent).toMatch(/approximati/i);
  });

  it('shows the ATS warning for the two-column model, not for the classic one', async () => {
    const h = mount(undefined);
    type($(h.root, '#mcv-text'), CV_TEXT);
    run(h);
    await flush();
    expect(h.root.querySelector('#mcv-ats-warning')).toBeNull();
    const two = BUILTIN_MODELS.find((m) => m.style.columns === 2)!;
    choose(h.root, two.id);
    run(h);
    await flush();
    expect($(h.root, '#mcv-ats-warning').textContent).toMatch(/colonnes/);
    expect($(h.root, '#mcv-preview').dataset.columns).toBe('2');
  });

  it('asks for a CV first', () => {
    const h = mount(undefined);
    run(h);
    expect($(h.root, '#mcv-error').textContent).toMatch(/CV/);
    expect(document.activeElement?.id).toBe('mcv-text');
  });
});

describe('model CV screen with a key', () => {
  it('offers the upload and reads the model file through the context', async () => {
    const h = mount(fakeClient());
    expect(h.root.querySelector('#mcv-model-upload')).not.toBeNull();
    await uploadModel(h);
    expect(h.loadModelFile).toHaveBeenCalledTimes(1);
    expect($(h.root, '#mcv-model-status').textContent).toMatch(/2 page/);
  });

  it('shows a clear message for an oversized or unsupported model file', async () => {
    const h = mount(fakeClient(), {
      ctx: { loadModelFile: vi.fn(async () => Promise.reject(new ModelFileError('too_big'))) },
    });
    await uploadModel(h);
    expect($(h.root, '#mcv-model-status').textContent).toMatch(/10 Mo/);
    (h.ctx.loadModelFile as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      throw new ModelFileError('unsupported');
    });
    await uploadModel(h, 'model.gif');
    expect($(h.root, '#mcv-model-status').textContent).toMatch(/PDF.*PNG|PNG.*PDF/);
  });

  it('shows the estimate with image tokens before sending, and Cancel sends nothing', async () => {
    const client = fakeClient();
    const h = mount(client);
    type($(h.root, '#mcv-text'), CV_TEXT);
    const textOnly = $(h.root, '#mcv-cost').textContent!;
    await uploadModel(h);
    const withImages = $(h.root, '#mcv-cost').textContent!;
    expect(withImages).toMatch(/€/);
    expect(withImages).toMatch(/estim/i);
    expect(withImages).not.toBe(textOnly);
    run(h);
    await flush();
    const confirmBox = $(h.root, '#mcv-confirm');
    expect(confirmBox.hidden).toBe(false);
    expect(confirmBox.textContent).toMatch(/€/);
    expect(confirmBox.textContent).toMatch(/image/i);
    expect(h.deps.analyzeModel).not.toHaveBeenCalled();
    $<HTMLButtonElement>(h.root, '#mcv-cancel').click();
    await flush();
    expect(confirmBox.hidden).toBe(true);
    expect(h.deps.analyzeModel).not.toHaveBeenCalled();
    expect(h.deps.restructureCv).not.toHaveBeenCalled();
    expect(client.complete).not.toHaveBeenCalled();
  });

  it('after Send: analyses the model, restructures with that style, previews with it', async () => {
    const client = fakeClient();
    const h = mount(client);
    type($(h.root, '#mcv-text'), CV_TEXT);
    type($(h.root, '#mcv-offer'), 'Développeur Python');
    await uploadModel(h);
    run(h);
    $<HTMLButtonElement>(h.root, '#mcv-send').click();
    await flush();
    expect(h.deps.analyzeModel).toHaveBeenCalledWith(client, ['data:image/jpeg;base64,P1', 'data:image/jpeg;base64,P2'], 'fr');
    const [c, cv, style, offer, lang] = h.deps.restructureCv.mock.calls[0];
    expect(c).toBe(client);
    expect(cv).toContain('Jane Doe');
    expect(style).toEqual(UPLOADED);
    expect(offer).toMatchObject({ text: 'Développeur Python' });
    expect(lang).toBe('fr');
    const preview = $(h.root, '#mcv-preview');
    expect(preview.dataset.columns).toBe('2');
    expect(preview.style.getPropertyValue('--cv-accent')).toMatch(/^#[0-9a-f]{6}$/);
    expect($(h.root, '#mcv-ats-warning').textContent).toMatch(/colonnes/);
    expect($(h.root, '#mcv-todo').textContent).toMatch(/1/);
  });

  it('with a built-in model: one restructure call after confirmation, no analysis', async () => {
    const h = mount(fakeClient());
    type($(h.root, '#mcv-text'), CV_TEXT);
    run(h);
    expect($(h.root, '#mcv-confirm').textContent).not.toMatch(/image/i);
    $<HTMLButtonElement>(h.root, '#mcv-send').click();
    await flush();
    expect(h.deps.analyzeModel).not.toHaveBeenCalled();
    expect(h.deps.restructureCv).toHaveBeenCalledTimes(1);
    expect(h.deps.restructureCv.mock.calls[0][2]).toEqual(BUILTIN_MODELS[0].style);
    expect(h.deps.restructureCv.mock.calls[0][3]).toBeUndefined();
  });

  it('shows an accessible progress status while running', async () => {
    let release!: () => void;
    const h = mount(fakeClient(), {
      deps: { analyzeModel: vi.fn(() => new Promise<ModelStyle>((r) => (release = () => r(UPLOADED)))) },
    });
    type($(h.root, '#mcv-text'), CV_TEXT);
    await uploadModel(h);
    run(h);
    $<HTMLButtonElement>(h.root, '#mcv-send').click();
    await flush();
    const status = $(h.root, '#mcv-progress');
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toMatch(/modèle/i);
    expect($<HTMLButtonElement>(h.root, '#mcv-run').disabled).toBe(true);
    release();
    await flush();
    expect(status.textContent).toBe('');
    expect(h.root.querySelector('#mcv-result')).not.toBeNull();
  });

  it('reports an API error without a result', async () => {
    const h = mount(fakeClient(), {
      deps: { restructureCv: vi.fn(async () => Promise.reject(new AiError('no_credit'))) },
    });
    type($(h.root, '#mcv-text'), CV_TEXT);
    run(h);
    $<HTMLButtonElement>(h.root, '#mcv-send').click();
    await flush();
    expect($(h.root, '#mcv-error').textContent).toMatch(/crédit/i);
    expect(h.root.querySelector('#mcv-result')).toBeNull();
  });

  it('refuses to run with the upload option but no model file', () => {
    const h = mount(fakeClient());
    type($(h.root, '#mcv-text'), CV_TEXT);
    choose(h.root, 'upload');
    run(h);
    expect($(h.root, '#mcv-error').textContent).toMatch(/modèle/);
    expect($(h.root, '#mcv-confirm').hidden).toBe(true);
  });
});

describe('model CV result: edit and export', () => {
  async function result(): Promise<Harness> {
    const h = mount(fakeClient());
    type($(h.root, '#mcv-text'), CV_TEXT);
    run(h);
    $<HTMLButtonElement>(h.root, '#mcv-send').click();
    await flush();
    return h;
  }

  it('updates the preview and the count when editing', async () => {
    const h = await result();
    type($(h.root, '#mcv-editor'), '# Jane Doe\n## Expérience\n- Acme');
    expect($(h.root, '#mcv-preview').textContent).toContain('Acme');
    expect($(h.root, '#mcv-todo').textContent).toMatch(/0/);
  });

  it('asks before exporting with placeholders left, and exports nothing on refusal', async () => {
    const h = await result();
    $<HTMLButtonElement>(h.root, '#mcv-download').click();
    expect(h.confirm).toHaveBeenCalledTimes(1);
    expect(h.exportPdf).not.toHaveBeenCalled();
  });

  it('exports the edited CV with the sanitized style variables', async () => {
    const h = await result();
    type($(h.root, '#mcv-editor'), '# Jane Doe\n## Expérience\n- <img src=x onerror=alert(1)> Acme');
    $<HTMLButtonElement>(h.root, '#mcv-download').click();
    expect(h.confirm).not.toHaveBeenCalled();
    const [html, vars] = h.exportPdf.mock.calls[0];
    expect(html).toContain('Acme');
    expect(html).not.toContain('<img');
    expect(vars['--cv-columns']).toBe(String(BUILTIN_MODELS[0].style.columns));
    expect(Object.keys(vars).every((k: string) => k.startsWith('--cv-'))).toBe(true);
  });
});

describe('model CV state across remounts', () => {
  it('keeps the inputs and the result after cleanup and remount (language switch)', async () => {
    const h = mount(undefined);
    type($(h.root, '#mcv-text'), CV_TEXT);
    run(h);
    await flush();
    (h.cleanup as () => void)();
    h.root.replaceChildren();
    setLang('en');
    const again = mountModelCv(h.root, h.ctx, h.deps as unknown as ModelCvDeps);
    h.cleanup = again;
    expect($<HTMLTextAreaElement>(h.root, '#mcv-text').value).toBe(CV_TEXT);
    expect($(h.root, '#mcv-preview').textContent).toContain('Jane Doe');
    expect($(h.root, '#mcv-result').textContent).toMatch(/approximation/i);
    expect(h.root.querySelectorAll('#mcv-form')).toHaveLength(1);
  });

  it('a run finishing after cleanup does not touch the old DOM; the remount shows it', async () => {
    let release!: () => void;
    const h = mount(fakeClient(), {
      deps: { restructureCv: vi.fn(() => new Promise<string>((r) => (release = () => r('# Jane Doe\n- Acme')))) },
    });
    type($(h.root, '#mcv-text'), CV_TEXT);
    run(h);
    $<HTMLButtonElement>(h.root, '#mcv-send').click();
    await flush();
    (h.cleanup as () => void)();
    const old = h.root;
    const oldHtml = old.innerHTML;
    release();
    await flush();
    expect(old.innerHTML).toBe(oldHtml);
    const root2 = document.createElement('div');
    document.body.appendChild(root2);
    h.cleanup = mountModelCv(root2, h.ctx, h.deps as unknown as ModelCvDeps);
    expect($(root2, '#mcv-preview').textContent).toContain('Acme');
    root2.remove();
  });
});

describe('model CV honesty', () => {
  it('says it is an approximation, in both languages, and never promises', () => {
    for (const l of ['fr', 'en'] as const) {
      setLang(l);
      const h = mount(undefined);
      expect(h.root.textContent).toMatch(/approximati/i);
      expect(h.root.textContent).not.toMatch(/100\s?%|top\s?3/i);
      (h.cleanup as () => void)();
      h.root.remove();
      current = undefined;
    }
  });
});

describe('model CV confirmation is bound to the sent payload', () => {
  it('editing the CV while confirming closes the box and sends nothing', async () => {
    const client = fakeClient();
    const h = mount(client);
    type($(h.root, '#mcv-text'), CV_TEXT);
    run(h);
    expect($(h.root, '#mcv-confirm').hidden).toBe(false);
    type($(h.root, '#mcv-text'), `${CV_TEXT}\nNouvelle ligne`);
    expect($(h.root, '#mcv-confirm').hidden).toBe(true);
    expect($(h.root, '#mcv-progress').textContent).toMatch(/rien n’a été envoyé/);
    $<HTMLButtonElement>(h.root, '#mcv-send').click();
    await flush();
    expect(h.deps.restructureCv).not.toHaveBeenCalled();
    expect(client.complete).not.toHaveBeenCalled();
    expect($<HTMLButtonElement>(h.root, '#mcv-run').disabled).toBe(false);
  });

  it('switching the model while confirming closes the box and sends nothing', async () => {
    const h = mount(fakeClient());
    type($(h.root, '#mcv-text'), CV_TEXT);
    await uploadModel(h);
    run(h);
    choose(h.root, BUILTIN_MODELS[1].id);
    expect($(h.root, '#mcv-confirm').hidden).toBe(true);
    $<HTMLButtonElement>(h.root, '#mcv-send').click();
    await flush();
    expect(h.deps.analyzeModel).not.toHaveBeenCalled();
    expect(h.deps.restructureCv).not.toHaveBeenCalled();
  });

  it('picking another model file or CV file, or changing offer or language, also closes it', async () => {
    const h = mount(fakeClient());
    type($(h.root, '#mcv-text'), CV_TEXT);
    await uploadModel(h);
    for (const change of [
      () => uploadModel(h, 'other.png'),
      async () => type($(h.root, '#mcv-offer'), 'Développeur'),
      async () => {
        const sel = $<HTMLSelectElement>(h.root, '#mcv-out-lang');
        sel.value = 'en';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      },
      async () => {
        const input = $<HTMLInputElement>(h.root, '#mcv-file');
        Object.defineProperty(input, 'files', { value: [new File(['%PDF'], 'cv.pdf')], configurable: true });
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await flush();
      },
    ]) {
      run(h);
      expect($(h.root, '#mcv-confirm').hidden).toBe(false);
      await change();
      expect($(h.root, '#mcv-confirm').hidden).toBe(true);
    }
    expect(h.deps.analyzeModel).not.toHaveBeenCalled();
  });

  it('sends exactly the payload the displayed estimate was computed from', async () => {
    const client = fakeClient();
    const h = mount(client);
    type($(h.root, '#mcv-text'), CV_TEXT);
    type($(h.root, '#mcv-offer'), 'Développeur Python');
    await uploadModel(h);
    run(h);
    const shown = $(h.root, '#mcv-confirm-text').textContent!;
    $<HTMLButtonElement>(h.root, '#mcv-send').click();
    await flush();
    const images = h.deps.analyzeModel.mock.calls[0][1] as string[];
    const [, cv, , offer] = h.deps.restructureCv.mock.calls[0];
    const expected = formatEur(
      estimateModelCostEur(client, { cvChars: (cv as string).length, offerChars: (offer as { text: string }).text.length, images: images.length }),
      'fr',
    );
    expect(shown).toContain(expected);
    expect(shown).toContain(`${images.length} image`);
    expect(cv).toBe(CV_TEXT);
  });

  it('never sends an upload that is still being read', async () => {
    let release!: (v: string[]) => void;
    const h = mount(fakeClient(), {
      ctx: { loadModelFile: vi.fn(() => new Promise<string[]>((r) => (release = r))) },
    });
    type($(h.root, '#mcv-text'), CV_TEXT);
    choose(h.root, 'upload');
    const input = $<HTMLInputElement>(h.root, '#mcv-model-file');
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'm.png')], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    run(h);
    expect($(h.root, '#mcv-error').textContent).toMatch(/encore en lecture/);
    expect($(h.root, '#mcv-confirm').hidden).toBe(true);
    release(['data:image/jpeg;base64,P1']);
    await flush();
    expect(h.deps.analyzeModel).not.toHaveBeenCalled();
  });
});
