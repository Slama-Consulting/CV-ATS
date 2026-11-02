import { describe, expect, it } from 'vitest';
import {
  buildSearchUrl,
  CUSTOM_SOURCES_KEY,
  DEFAULT_SOURCES,
  loadCustomSources,
  MAX_CUSTOM_SOURCES,
  saveCustomSources,
  validateCustomSource,
  type LinkSource,
} from '../../src/search/sources';

function mem(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  } as Storage;
}

function ok(label: string, url: string): LinkSource {
  const r = validateCustomSource(label, url);
  if (!r.ok) throw new Error(`invalid: ${r.reason}`);
  return r.source;
}

describe('DEFAULT_SOURCES', () => {
  it('has no duplicate ids and the twelve required sites', () => {
    const ids = DEFAULT_SOURCES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    const labels = DEFAULT_SOURCES.map((s) => s.label);
    for (const l of ['Free-Work', 'APEC', 'Comet', 'Crème de la Crème', 'FreelanceRepublik', 'LeHibou', 'Codeur.com', 'Pylote', 'Upwork', 'Welcome to the Jungle', 'Indeed', 'LinkedIn']) {
      expect(labels).toContain(l);
    }
  });

  it('every urlTemplate that exists is https and contains {mots}', () => {
    for (const s of DEFAULT_SOURCES) {
      if (s.urlTemplate === undefined) continue;
      expect(s.urlTemplate.startsWith('https://')).toBe(true);
      expect(s.urlTemplate).toContain('{mots}');
    }
  });

  it('a site without a verified template has an https homeUrl instead', () => {
    for (const s of DEFAULT_SOURCES) {
      if (s.urlTemplate === undefined) {
        expect(s.homeUrl?.startsWith('https://')).toBe(true);
        expect(s.homeUrl).not.toContain('{mots}');
      }
    }
  });

  it('exactly Free-Work and Codeur.com are engines (engine/SOURCES.md); every other site is a link', () => {
    expect(DEFAULT_SOURCES.filter((s) => s.kind === 'engine').map((s) => s.label)).toEqual(['Free-Work', 'Codeur.com']);
    for (const l of ['LinkedIn', 'APEC', 'Upwork', 'Indeed', 'Comet', 'Welcome to the Jungle', 'LeHibou', 'FreelanceRepublik']) {
      expect(DEFAULT_SOURCES.find((s) => s.label === l)?.kind).toBe('link');
    }
  });

  it('Codeur.com has no search template (the engine filters locally; robots.txt forbids query strings) but keeps its list page', () => {
    const c = DEFAULT_SOURCES.find((s) => s.label === 'Codeur.com')!;
    expect(c.id).toBe('codeur');
    expect(c.urlTemplate).toBeUndefined();
    expect(c.homeUrl).toBe('https://www.codeur.com/projects');
  });

  it('Free-Work keeps its link template (the page can still open it)', () => {
    const fw = DEFAULT_SOURCES.find((s) => s.label === 'Free-Work')!;
    expect(fw.id).toBe('free-work');
    expect(fw.urlTemplate).toBe('https://www.free-work.com/fr/tech-it/jobs?query={mots}&contracts=contractor');
  });

  it('is immutable at the top level', () => {
    expect(Object.isFrozen(DEFAULT_SOURCES)).toBe(true);
  });
});

describe('buildSearchUrl', () => {
  it('encodes the keywords into {mots}', () => {
    const s = ok('Mon site', 'https://x.com/?q={mots}');
    const url = buildSearchUrl(s, ['Android', 'Tech Lead']);
    expect(url).toContain('Android%20Tech%20Lead');
    expect(url).not.toContain('{mots}');
  });

  it('encodes reserved characters and keeps $ patterns literal', () => {
    const s = ok('Mon site', 'https://x.com/?q={mots}');
    expect(buildSearchUrl(s, ['C&D', 'a=b#c', "$&"])).toBe('https://x.com/?q=C%26D%20a%3Db%23c%20%24%26');
  });

  it('encodes hostile keywords exactly', () => {
    const s = ok('Mon site', 'https://x.com/?q={mots}');
    expect(buildSearchUrl(s, ['?'])).toBe('https://x.com/?q=%3F');
    expect(buildSearchUrl(s, ['é'])).toBe('https://x.com/?q=%C3%A9');
    expect(buildSearchUrl(s, ['"', "'"])).toBe("https://x.com/?q=%22%20'");
    expect(buildSearchUrl(s, ['a&b=c#x'])).toBe('https://x.com/?q=a%26b%3Dc%23x');
  });

  it('keeps hostile input inside the q parameter', () => {
    const s = ok('Mon site', 'https://x.com/?q={mots}');
    for (const raw of ['a&b=c#x', '?x=1', 'a/../b', '"><script>', "o'neil"]) {
      const u = new URL(buildSearchUrl(s, [raw])!);
      expect(u.searchParams.get('q')).toBe(raw);
      expect([...u.searchParams.keys()]).toEqual(['q']);
      expect(u.hash).toBe('');
      expect(u.host).toBe('x.com');
    }
  });

  it('does not throw on a lone surrogate', () => {
    const s = ok('Mon site', 'https://x.com/?q={mots}');
    expect(() => buildSearchUrl(s, ['\uD800'])).not.toThrow();
    expect(buildSearchUrl(s, ['a\uD800b', '\uDC00'])).toBe('https://x.com/?q=a%EF%BF%BDb%20%EF%BF%BD');
  });

  it('returns undefined when the source has no template', () => {
    const s: LinkSource = { id: 'a', label: 'A', kind: 'link', freelance: true, homeUrl: 'https://a.com/' };
    expect(buildSearchUrl(s, ['x'])).toBeUndefined();
  });

  it('works for every default template', () => {
    for (const s of DEFAULT_SOURCES) {
      const u = buildSearchUrl(s, ['Android']);
      if (s.urlTemplate) expect(u).toMatch(/^https:\/\/.*Android/);
      else expect(u).toBeUndefined();
    }
  });
});

describe('validateCustomSource', () => {
  it('accepts a good source', () => {
    const r = validateCustomSource('  Mon site ', 'https://x.com/s?q={mots}');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.source.label).toBe('Mon site');
      expect(r.source.kind).toBe('link');
      expect(r.source.urlTemplate).toBe('https://x.com/s?q={mots}');
    }
  });

  it('rejects http', () => {
    expect(validateCustomSource('Mon site', 'http://x.com/?q={mots}')).toEqual({ ok: false, reason: 'https' });
  });

  it('rejects a missing placeholder', () => {
    expect(validateCustomSource('Mon site', 'https://x.com/?q=android')).toEqual({ ok: false, reason: 'placeholder' });
  });

  it('rejects javascript: and local addresses', () => {
    for (const u of [
      'javascript:alert({mots})',
      'https://127.0.0.1/?q={mots}',
      'https://localhost/?q={mots}',
      'https://app.localhost/?q={mots}',
      'https://10.0.0.5/?q={mots}',
      'https://192.168.1.1/?q={mots}',
      'https://172.16.0.1/?q={mots}',
      'https://169.254.169.254/?q={mots}',
      'https://[::1]/?q={mots}',
      'https://intranet/?q={mots}',
      'https://user:pw@x.com/?q={mots}',
      'https://{mots}.evil.com/',
      'https://8.8.8.8/?q={mots}',
      'https://[2001:db8::1]/?q={mots}',
      'https://[::ffff:127.0.0.1]/?q={mots}',
      'data:text/html,{mots}',
      'https://LOCALHOST/?q={mots}',
      'https://localhost./?q={mots}',
      'https://127.0.0.1./?q={mots}',
      'https://0x7f.1/?q={mots}',
      'https://2130706433/?q={mots}',
      'https://foo.local/?q={mots}',
      'https://100.64.0.1/?q={mots}',
      'https://user@x.com/?q={mots}',
    ]) {
      expect(validateCustomSource('Mon site', u), u).toEqual({ ok: false, reason: 'host' });
    }
  });

  it('rejects an empty or whitespace label', () => {
    expect(validateCustomSource('', 'https://x.com/?q={mots}')).toEqual({ ok: false, reason: 'label' });
    expect(validateCustomSource('   ', 'https://x.com/?q={mots}')).toEqual({ ok: false, reason: 'label' });
  });

  it('gives different ids to different sources and never collides with a default id', () => {
    const a = ok('Site', 'https://a.com/?q={mots}');
    const b = ok('Site', 'https://b.com/?q={mots}');
    expect(a.id).not.toBe(b.id);
    expect(DEFAULT_SOURCES.map((s) => s.id)).not.toContain(a.id);
  });
});

describe('custom sources storage', () => {
  it('round-trips', () => {
    const m = mem();
    const list = [ok('A', 'https://a.com/?q={mots}'), ok('B', 'https://b.com/?q={mots}')];
    saveCustomSources(() => m, list);
    expect(loadCustomSources(() => m)).toEqual(list);
    expect(m.getItem(CUSTOM_SOURCES_KEY)).toBeTruthy();
  });

  it('caps at 20', () => {
    const m = mem();
    const list = Array.from({ length: 25 }, (_, i) => ok(`S${i}`, `https://s${i}.com/?q={mots}`));
    saveCustomSources(() => m, list);
    expect(loadCustomSources(() => m)).toHaveLength(MAX_CUSTOM_SOURCES);
  });

  it('survives corrupted JSON, wrong shapes and unsafe entries', () => {
    const m = mem();
    m.setItem(CUSTOM_SOURCES_KEY, '{not json');
    expect(loadCustomSources(() => m)).toEqual([]);
    m.setItem(CUSTOM_SOURCES_KEY, '{"a":1}');
    expect(loadCustomSources(() => m)).toEqual([]);
    const good = ok('Good', 'https://g.com/?q={mots}');
    m.setItem(
      CUSTOM_SOURCES_KEY,
      JSON.stringify([
        null,
        42,
        { id: 'x', label: 'Evil', kind: 'link', urlTemplate: 'javascript:alert({mots})', freelance: false },
        { id: 'y', label: 'Local', kind: 'link', urlTemplate: 'https://127.0.0.1/?q={mots}', freelance: false },
        { id: 'z', label: '', kind: 'link', urlTemplate: 'https://e.com/?q={mots}', freelance: false },
        { ...good, kind: 'engine' },
        good,
        good,
      ]),
    );
    const loaded = loadCustomSources(() => m);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.kind).toBe('link');
    expect(loaded[0]!.label).toBe('Good');
  });

  it('survives a throwing or missing storage', () => {
    const boom = (() => {
      throw new Error('blocked');
    }) as () => Storage;
    const throwing = {
      getItem: () => {
        throw new Error('x');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('x');
      },
    } as unknown as Storage;
    expect(loadCustomSources(boom)).toEqual([]);
    expect(loadCustomSources(() => throwing)).toEqual([]);
    expect(loadCustomSources(() => undefined)).toEqual([]);
    expect(() => saveCustomSources(boom, [ok('A', 'https://a.com/?q={mots}')])).not.toThrow();
    expect(() => saveCustomSources(() => throwing, [ok('A', 'https://a.com/?q={mots}')])).not.toThrow();
    expect(() => saveCustomSources(() => undefined, [])).not.toThrow();
  });

  it('removes the key when the list is empty', () => {
    const m = mem();
    saveCustomSources(() => m, [ok('A', 'https://a.com/?q={mots}')]);
    saveCustomSources(() => m, []);
    expect(m.getItem(CUSTOM_SOURCES_KEY)).toBeNull();
  });
});
