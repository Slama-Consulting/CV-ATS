// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../src/i18n';
import type { AppContext, ModelCvMount } from '../../src/ui/app';
import { mountLazy } from '../../src/ui/lazyScreen';

const ctx = {} as AppContext;

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
}

let unhandled: unknown[] = [];
const onUnhandled = (e: unknown) => unhandled.push(e);

beforeEach(() => {
  setLang('fr');
  unhandled = [];
  process.on('unhandledRejection', onUnhandled);
});
afterEach(() => {
  process.off('unhandledRejection', onUnhandled);
});

function screen(cleanup = vi.fn()) {
  const mount = vi.fn<ModelCvMount>((root) => {
    const p = document.createElement('p');
    p.id = 'mounted';
    root.replaceChildren(p);
    return cleanup;
  });
  return { mount, cleanup };
}

describe('mountLazy', () => {
  it('shows a loading status, then mounts and forwards the cleanup', async () => {
    const root = document.createElement('div');
    const { mount, cleanup } = screen();
    const stop = mountLazy(root, async () => mount, ctx);
    expect(root.querySelector('[role="status"]')?.textContent).toMatch(/Chargement/);
    await flush();
    expect(mount).toHaveBeenCalledWith(root, ctx);
    expect(root.querySelector('#mounted')).not.toBeNull();
    stop();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('on a failed load shows a localized error and Retry, without an unhandled rejection', async () => {
    const root = document.createElement('div');
    mountLazy(root, () => Promise.reject(new Error('chunk 404')), ctx);
    await flush();
    expect(root.querySelector('[role="alert"]')?.textContent).toMatch(/pas pu se charger/);
    expect(root.querySelector('button')?.textContent).toBe('Réessayer');
    expect(unhandled).toEqual([]);
  });

  it('Retry runs the loader again and mounts the screen when it succeeds', async () => {
    const root = document.createElement('div');
    const { mount } = screen();
    const load = vi.fn<() => Promise<ModelCvMount>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(mount);
    mountLazy(root, load, ctx);
    await flush();
    root.querySelector('button')!.click();
    expect(root.querySelector('[role="status"]')).not.toBeNull();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(root.querySelector('#mounted')).not.toBeNull();
  });

  it('a cleanup during loading means nothing mounts afterwards', async () => {
    const root = document.createElement('div');
    const { mount, cleanup } = screen();
    let release!: (m: ModelCvMount) => void;
    const stop = mountLazy(root, () => new Promise<ModelCvMount>((r) => (release = r)), ctx);
    stop();
    release(mount);
    await flush();
    expect(mount).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
  });

  it('a cleanup in the failed state ignores a later retry result', async () => {
    const root = document.createElement('div');
    const { mount } = screen();
    let release!: (m: ModelCvMount) => void;
    const load = vi
      .fn<() => Promise<ModelCvMount>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(() => new Promise<ModelCvMount>((r) => (release = r)));
    const stop = mountLazy(root, load, ctx);
    await flush();
    root.querySelector('button')!.click();
    stop();
    release(mount);
    await flush();
    expect(mount).not.toHaveBeenCalled();
  });

  it('a mount that throws shows the error state instead of rejecting', async () => {
    const root = document.createElement('div');
    mountLazy(root, async () => () => {
      throw new Error('boom');
    }, ctx);
    await flush();
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    expect(unhandled).toEqual([]);
  });

  it('speaks English when the UI is in English', async () => {
    setLang('en');
    const root = document.createElement('div');
    mountLazy(root, () => Promise.reject(new Error('x')), ctx);
    await flush();
    expect(root.querySelector('button')?.textContent).toBe('Try again');
  });
});
