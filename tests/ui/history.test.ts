// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScoreResult } from '../../src/core/score';
import { setLang } from '../../src/i18n';
import type { PipelineEvent, PipelineInput } from '../../src/pipeline/pipeline';
import { createApp, type AppDeps } from '../../src/ui/app';
import {
  HISTORY_KEY,
  MAX_ENTRIES,
  addEntry,
  clearHistory,
  historyEnabled,
  loadHistory,
  offerLabel,
  removeEntry,
  setHistoryEnabled,
  type HistoryEntry,
} from '../../src/ui/history';

const sc = (total: number): ScoreResult => ({ total, kind: 'partial', parts: { ats: 20, keywords: 10 } });
const store = () => window.localStorage;

function entry(id: string, over: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    id,
    at: 1_700_000_000_000,
    offer: 'Développeur Python',
    lang: 'fr',
    hasKey: true,
    titleOnly: false,
    before: sc(52),
    score: sc(56),
    findings: [{ quote: 'q', problem: 'mot-clé manquant : Kubernetes', flaggedBy: ['keywords'], severity: 4 }],
    missingLabels: ['Kubernetes'],
    cv: '# Jane Doe',
    ...over,
  };
}

beforeEach(() => {
  setLang('fr');
  window.localStorage.clear();
});

describe('history storage', () => {
  it('stores newest first and caps the list', () => {
    for (let i = 0; i < MAX_ENTRIES + 5; i++) addEntry(store, entry(`e${i}`));
    const list = loadHistory(store);
    expect(list).toHaveLength(MAX_ENTRIES);
    expect(list[0]!.id).toBe(`e${MAX_ENTRIES + 4}`);
  });

  it('removes one entry and clears all', () => {
    addEntry(store, entry('a'));
    addEntry(store, entry('b'));
    expect(removeEntry(store, 'a').map((e) => e.id)).toEqual(['b']);
    clearHistory(store);
    expect(loadHistory(store)).toEqual([]);
    expect(window.localStorage.getItem(HISTORY_KEY)).toBeNull();
  });

  it('ignores corrupt or hand-edited storage', () => {
    window.localStorage.setItem(HISTORY_KEY, '{not json');
    expect(loadHistory(store)).toEqual([]);
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify([{ id: 'x' }, 7, null, entry('ok')]));
    expect(loadHistory(store).map((e) => e.id)).toEqual(['ok']);
  });

  it('survives a storage that throws', () => {
    const bad = (() => {
      throw new Error('blocked');
    }) as unknown as () => Storage;
    expect(loadHistory(bad)).toEqual([]);
    expect(() => addEntry(bad, entry('a'))).not.toThrow();
    expect(historyEnabled(bad)).toBe(true);
    expect(() => setHistoryEnabled(bad, false)).not.toThrow();
  });

  it('is on by default and remembers being turned off', () => {
    expect(historyEnabled(store)).toBe(true);
    setHistoryEnabled(store, false);
    expect(historyEnabled(store)).toBe(false);
    setHistoryEnabled(store, true);
    expect(historyEnabled(store)).toBe(true);
  });

  it('labels an offer by its title, or its first words', () => {
    expect(offerLabel({ title: 'Dev  Python', text: '' })).toBe('Dev Python');
    expect(offerLabel({ text: `a ${'b'.repeat(200)}` }).length).toBeLessThanOrEqual(80);
  });
});

describe('history in the app', () => {
  let root: HTMLElement;
  let app: { destroy(): void };

  function mount(): void {
    root = document.createElement('div');
    document.body.appendChild(root);
    const run = async (_i: PipelineInput, emit: (e: PipelineEvent) => void) => {
      emit({ type: 'finished', score: sc(56), before: sc(52), cv: '# Jane Doe\n\nPython' });
    };
    const deps: Partial<AppDeps> = {
      runPipeline: run as unknown as AppDeps['runPipeline'],
      mountScene: () => ({ handle() {}, destroy() {} }),
      confirm: vi.fn(() => true),
      storage: () => window.localStorage,
    };
    app = createApp(root, deps);
  }

  const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel);
  const tick = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  };

  async function analyse(): Promise<void> {
    const cv = q<HTMLTextAreaElement>('#cv-text')!;
    cv.value = 'Jane Doe\njane@example.com\nExpérience\nDéveloppeuse Python 2019 - 2023';
    cv.dispatchEvent(new Event('input', { bubbles: true }));
    const offer = q<HTMLTextAreaElement>('#offer-text')!;
    offer.value = 'Nous recherchons un développeur Python pour rejoindre notre équipe. Vous travaillerez sur SQL et Kubernetes.';
    offer.dispatchEvent(new Event('input', { bubbles: true }));
    q<HTMLFormElement>('#analyze-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await tick();
  }

  afterEach(() => {
    app?.destroy();
    root?.remove();
  });

  it('saves a finished run and lists it in the history screen', async () => {
    mount();
    await analyse();
    q('#see-results')!.click();
    expect(loadHistory(store)).toHaveLength(1);
    q('#history-link')!.click();
    expect(q('#history-list')!.querySelectorAll('li.history__item')).toHaveLength(1);
    expect(q('.history__scores')!.textContent).toContain('52');
    expect(q('.history__scores')!.textContent).toContain('56');
  });

  it('never stores the original CV', async () => {
    mount();
    await analyse();
    expect(window.localStorage.getItem(HISTORY_KEY)).not.toContain('jane@example.com');
  });

  it('reopens a past run on the results screen', async () => {
    mount();
    await analyse();
    q('#see-results')!.click();
    q('#start-over')!.click();
    q('#history-link')!.click();
    q<HTMLButtonElement>('.history__open')!.click();
    expect(q('#results-heading')).not.toBeNull();
    expect(q('#cv-result')!.textContent).toContain('Jane Doe');
  });

  it('saves nothing when turned off', async () => {
    setHistoryEnabled(store, false);
    mount();
    await analyse();
    expect(loadHistory(store)).toEqual([]);
    q('#history-link')!.click();
    expect(q('#history-empty')).not.toBeNull();
  });

  it('deletes one entry and clears all after confirmation', async () => {
    addEntry(store, entry('a'));
    addEntry(store, entry('b'));
    mount();
    q('#history-link')!.click();
    q<HTMLButtonElement>('.history__remove')!.click();
    expect(loadHistory(store)).toHaveLength(1);
    q<HTMLButtonElement>('#history-clear')!.click();
    expect(loadHistory(store)).toHaveLength(0);
  });

  it('renders offer text as text, never as markup', () => {
    addEntry(store, entry('x', { offer: '<img src=x onerror=alert(1)>' }));
    mount();
    q('#history-link')!.click();
    expect(root.querySelector('.history__offer img')).toBeNull();
    expect(q('.history__offer')!.textContent).toContain('<img');
  });

  it('is unavailable while an analysis is running', async () => {
    root = document.createElement('div');
    document.body.appendChild(root);
    app = createApp(root, {
      runPipeline: (() => new Promise(() => {})) as unknown as AppDeps['runPipeline'],
      mountScene: () => ({ handle() {}, destroy() {} }),
      storage: () => window.localStorage,
    });
    await analyse();
    expect(q<HTMLButtonElement>('#history-link')!.disabled).toBe(true);
  });
});
