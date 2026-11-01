import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startServer, SEARCH_TIMEOUT_MS, type SourceRunner } from '../src/server';
import type { EngineEvent } from '../../src/search/protocol';
import { makeDist, makeListing, parseSse, request, until, type Res } from './helpers';

type Started = Awaited<ReturnType<typeof startServer>>;

const SOURCES = [
  { id: 'free-work', label: 'Free-Work' },
  { id: 'other', label: 'Other' },
];
const VALID = { titles: ['Architecte logiciel'], sourceIds: ['free-work'], maxPerSource: 20, zone: 'Paris' };

let fixture: { root: string; dist: string };
let started: Started | undefined;
let port = 0;

async function boot(runSource: SourceRunner, extra: { searchTimeoutMs?: number; settleWaitMs?: number } = {}): Promise<Started> {
  started = await startServer({ distDir: fixture.dist, port: 0, runSource, sources: SOURCES, ...extra });
  port = Number(new URL(started.url).port);
  return started;
}

const noop: SourceRunner = async () => {};

function auth(extra: Record<string, string> = {}): Record<string, string> {
  return { 'X-Engine-Token': started!.token, ...extra };
}

function post(body: unknown, headers: Record<string, string> = {}, raw = false): Promise<Res> {
  return request({
    url: started!.url,
    method: 'POST',
    path: '/search',
    headers: auth({ 'Content-Type': 'application/json', ...headers }),
    body: raw ? (body as string) : JSON.stringify(body),
  });
}

/** Opens a search and returns the live request so a test can hang up on it. */
function openSearch(onFirstData?: () => void): http.ClientRequest {
  const req = http.request(
    {
      host: '127.0.0.1',
      port,
      method: 'POST',
      path: '/search',
      headers: { 'X-Engine-Token': started!.token, 'Content-Type': 'application/json' },
      agent: false,
    },
    (res) => {
      res.once('data', () => onFirstData?.());
      res.on('data', () => {});
      res.on('error', () => {});
    },
  );
  req.on('error', () => {});
  req.end(JSON.stringify(VALID));
  return req;
}

function connectError(host: string, p: number): Promise<NodeJS.ErrnoException | null> {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port: p });
    sock.once('connect', () => {
      sock.destroy();
      resolve(null);
    });
    sock.once('error', (e) => resolve(e as NodeJS.ErrnoException));
  });
}

beforeEach(() => {
  fixture = makeDist();
});
afterEach(async () => {
  await started?.close();
  started = undefined;
  fs.rmSync(fixture.root, { recursive: true, force: true });
});

describe('binding', () => {
  it('url is on 127.0.0.1 and the token is 48 hex chars', async () => {
    const s = await boot(noop);
    expect(s.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(s.token).toMatch(/^[0-9a-f]{48}$/);
  });

  it('is bound to 127.0.0.1 exactly', async () => {
    const s = await boot(noop);
    expect(s.address).toBe('127.0.0.1');
  });

  it('does not listen on any other interface', async (ctx) => {
    await boot(noop);
    const lan = Object.values(os.networkInterfaces())
      .flat()
      .filter((i) => i && i.family === 'IPv4' && !i.internal)
      .map((i) => i!.address);
    if (lan.length === 0) ctx.skip();
    for (const address of lan) {
      expect((await connectError(address, port))?.code, address).toBe('ECONNREFUSED');
    }
    expect(await connectError('::1', port)).not.toBeNull();
  });

  it('reports a busy port with a clear message', async () => {
    const blocker = net.createServer();
    await new Promise<void>((r) => blocker.listen(0, '127.0.0.1', r));
    const busy = (blocker.address() as net.AddressInfo).port;
    await expect(startServer({ distDir: fixture.dist, port: busy, runSource: noop })).rejects.toThrow(
      new RegExp(`${busy}.*déjà utilisé`),
    );
    await new Promise((r) => blocker.close(r));
  });

  it('two servers get different tokens', async () => {
    const a = await boot(noop);
    const b = await startServer({ distDir: fixture.dist, port: 0, runSource: noop });
    expect(b.token).not.toBe(a.token);
    await b.close();
  });
});

describe('/ping', () => {
  it('answers 200 with engine info and the source list', async () => {
    await boot(noop);
    const r = await request({ url: started!.url, path: '/ping', headers: auth() });
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    const body = JSON.parse(r.body);
    expect(body).toEqual({ engine: true, version: expect.any(String), sources: SOURCES });
    expect(body.version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('lists no source by default', async () => {
    started = await startServer({ distDir: fixture.dist, port: 0, runSource: noop });
    const r = await request({ url: started.url, path: '/ping', headers: { 'X-Engine-Token': started.token } });
    expect(JSON.parse(r.body).sources).toEqual([]);
  });

  it('403 without token, empty body', async () => {
    await boot(noop);
    const r = await request({ url: started!.url, path: '/ping' });
    expect(r.status).toBe(403);
    expect(r.body).toBe('');
  });

  it('403 with a wrong token, a wrong-length token and an empty token', async () => {
    await boot(noop);
    for (const t of ['0'.repeat(48), 'x', '', started!.token + 'a']) {
      const r = await request({ url: started!.url, path: '/ping', headers: { 'X-Engine-Token': t } });
      expect(r.status).toBe(403);
      expect(r.body).toBe('');
    }
  });

  it('403 for Host evil.example even with the right token', async () => {
    await boot(noop);
    const r = await request({ url: started!.url, path: '/ping', headers: auth({ Host: 'evil.example' }) });
    expect(r.status).toBe(403);
    expect(r.body).toBe('');
  });

  it('403 for the right host name on the wrong port, 200 for localhost:port', async () => {
    await boot(noop);
    const bad = await request({ url: started!.url, path: '/ping', headers: auth({ Host: '127.0.0.1:1' }) });
    expect(bad.status).toBe(403);
    const good = await request({ url: started!.url, path: '/ping', headers: auth({ Host: `localhost:${port}` }) });
    expect(good.status).toBe(200);
  });

  it('403 for a foreign Origin or a null Origin; 200 for the same origin', async () => {
    await boot(noop);
    for (const origin of ['https://evil.example', 'null', `http://127.0.0.1:${port + 1}`]) {
      const r = await request({ url: started!.url, path: '/ping', headers: auth({ Origin: origin }) });
      expect(r.status, origin).toBe(403);
      expect(r.body, origin).toBe('');
    }
    const ok = await request({ url: started!.url, path: '/ping', headers: auth({ Origin: `http://127.0.0.1:${port}` }) });
    expect(ok.status).toBe(200);
  });

  it('only GET (405 otherwise)', async () => {
    await boot(noop);
    const r = await request({ url: started!.url, path: '/ping', method: 'POST', headers: auth() });
    expect(r.status).toBe(405);
  });

  it('forbids framing on every kind of response', async () => {
    await boot(noop);
    const responses: Res[] = [
      await request({ url: started!.url, path: '/ping', headers: auth() }),
      await request({ url: started!.url, path: '/ping' }),
      await request({ url: started!.url, path: '/', headers: { Host: 'evil.example' } }),
      await request({ url: started!.url, path: '/' }),
      await request({ url: started!.url, path: '/assets/app.js' }),
      await request({ url: started!.url, path: '/assets/app.js', method: 'HEAD' }),
      await request({ url: started!.url, path: '/nope' }),
      await request({ url: started!.url, path: '/assets/app.js', method: 'POST' }),
      await request({ url: started!.url, path: '/search', headers: auth() }),
      await post({ ...VALID, titles: [] }),
      await post(VALID, { 'Content-Type': 'text/plain' }),
      await post(VALID),
      await post({ ...VALID, zone: 'x'.repeat(17 * 1024) }),
    ];
    expect(responses.map((r) => r.status)).toEqual([200, 403, 403, 200, 200, 200, 404, 405, 405, 400, 415, 200, 413]);
    for (const r of responses) {
      expect(r.headers['x-frame-options']).toBe('DENY');
      expect(r.headers['content-security-policy']).toBe("frame-ancestors 'none'");
    }
  });

  it('sends no CORS header, not even on OPTIONS or errors', async () => {
    await boot(noop);
    const same = { Origin: `http://127.0.0.1:${port}` };
    const responses = [
      await request({ url: started!.url, path: '/ping', headers: auth() }),
      await request({ url: started!.url, path: '/ping' }),
      await request({ url: started!.url, path: '/', headers: { Origin: 'https://evil.example' } }),
      await request({ url: started!.url, path: '/search', method: 'OPTIONS', headers: same }),
      await request({ url: started!.url, path: '/search', method: 'OPTIONS', headers: auth(same) }),
      await request({ url: started!.url, path: '/index.html' }),
    ];
    for (const r of responses) {
      expect(Object.keys(r.headers).filter((h) => h.startsWith('access-control-'))).toEqual([]);
    }
  });
});

describe('static serving', () => {
  it('serves index.html at / and /index.html with the injected engine token', async () => {
    const s = await boot(noop);
    for (const p of ['/', '/index.html']) {
      const r = await request({ url: s.url, path: p });
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      expect(r.headers['cache-control']).toBe('no-store');
      expect(r.body).toContain(`<meta name="engine-token" content="${s.token}">`);
      expect(r.body.indexOf('engine-token')).toBeLessThan(r.body.indexOf('</head>'));
      expect(r.body.match(/engine-token/g)).toHaveLength(1);
      expect(r.body).toContain('<body>hi</body>');
    }
  });

  it('injects the token even when the page has no </head>', async () => {
    fs.writeFileSync(path.join(fixture.dist, 'index.html'), '<p>bare</p>');
    const s = await boot(noop);
    const r = await request({ url: s.url, path: '/' });
    expect(r.body).toContain(`<meta name="engine-token" content="${s.token}">`);
    expect(r.body).toContain('<p>bare</p>');
  });

  it('injects after <head>, else after the doctype, never before it', async () => {
    const cases: Array<[string, (t: string) => string]> = [
      ['<!doctype html><html><head lang="x"><title>t</title></head><body></body></html>', (t) => `<!doctype html><html><head lang="x">${t}<title>t</title></head><body></body></html>`],
      ['<!DOCTYPE html>\n<p>no head</p>', (t) => `<!DOCTYPE html>${t}\n<p>no head</p>`],
      ['<!doctype html><header>h</header>', (t) => `<!doctype html>${t}<header>h</header>`],
      ['<p>bare</p>', (t) => `${t}<p>bare</p>`],
    ];
    for (const [html, expected] of cases) {
      fs.writeFileSync(path.join(fixture.dist, 'index.html'), html);
      const s = await boot(noop);
      const r = await request({ url: s.url, path: '/' });
      expect(r.body, html).toBe(expected(`<meta name="engine-token" content="${s.token}">`));
      await s.close();
      started = undefined;
    }
  });

  it('serves each asset with the right content type and nosniff', async () => {
    const s = await boot(noop);
    const expected: Record<string, string> = {
      '/assets/app.js': 'text/javascript; charset=utf-8',
      '/assets/style.css': 'text/css; charset=utf-8',
      '/data.json': 'application/json; charset=utf-8',
      '/logo.svg': 'image/svg+xml',
      '/p.png': 'image/png',
      '/f.woff2': 'font/woff2',
      '/favicon.ico': 'image/x-icon',
      '/site.webmanifest': 'application/manifest+json',
    };
    for (const [p, type] of Object.entries(expected)) {
      const r = await request({ url: s.url, path: p });
      expect(r.status, p).toBe(200);
      expect(r.headers['content-type'], p).toBe(type);
      expect(r.headers['x-content-type-options'], p).toBe('nosniff');
    }
    const js = await request({ url: s.url, path: '/assets/app.js' });
    expect(js.body).toBe('console.log(1)');
  });

  it('answers HEAD without a body, other methods with 405', async () => {
    const s = await boot(noop);
    const head = await request({ url: s.url, path: '/assets/app.js', method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.body).toBe('');
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const r = await request({ url: s.url, path: '/assets/app.js', method, body: 'x' });
      expect(r.status, method).toBe(405);
    }
  });

  it('404 for unknown paths, directories (no listing) and dotfiles', async () => {
    const s = await boot(noop);
    for (const p of ['/nope.js', '/assets', '/assets/', '/assets/nope', '/.hidden']) {
      const r = await request({ url: s.url, path: p });
      expect(r.status, p).toBe(404);
      expect(r.body, p).not.toContain('app.js');
    }
  });

  it('rejects the Host/Origin of a rebinding page on static files too', async () => {
    const s = await boot(noop);
    const r = await request({ url: s.url, path: '/', headers: { Host: 'evil.example' } });
    expect(r.status).toBe(403);
    expect(r.body).toBe('');
    const o = await request({ url: s.url, path: '/', headers: { Origin: 'https://evil.example' } });
    expect(o.status).toBe(403);
  });

  it('never reads outside distDir', async () => {
    const s = await boot(noop);
    const attempts = [
      '/../secret.txt',
      '/../package.json',
      '/%2e%2e/secret.txt',
      '/%2E%2E/secret.txt',
      '/assets/../../secret.txt',
      '/assets/%2e%2e/%2e%2e/secret.txt',
      '/..%2fsecret.txt',
      '/..%2Fsecret.txt',
      '/..%5csecret.txt',
      '/..\\secret.txt',
      '/assets\\..\\..\\secret.txt',
      '/%00/../secret.txt',
      '/index.html%00.txt',
      '/secret.txt%00',
      '//secret.txt',
      `/${fixture.root.replace(/\\/g, '/')}/secret.txt`,
      `/${encodeURIComponent(path.join(fixture.root, 'secret.txt'))}`,
      '/C:/Windows/win.ini',
      '/C%3A%5CWindows%5Cwin.ini',
      '/%252e%252e/secret.txt',
      '/assets/app.js::$DATA',
      '/%',
      '/%zz',
    ];
    for (const p of attempts) {
      const r = await request({ url: s.url, path: p });
      expect(r.body, p).not.toContain('TOP-SECRET');
      expect(r.body, p).not.toContain('"secret":true');
      expect([400, 404], p).toContain(r.status);
    }
  });

  function trySymlink(target: string, link: string, type: 'file' | 'junction'): boolean {
    try {
      fs.symlinkSync(target, link, type);
      return true;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'EPERM' || code === 'EACCES') return false;
      throw e;
    }
  }

  it('does not follow a directory junction that points outside distDir', async (ctx) => {
    // Junctions need no privilege on Windows; elsewhere this is an ordinary directory symlink.
    if (!trySymlink(fixture.root, path.join(fixture.dist, 'linkdir'), 'junction')) ctx.skip();
    const s = await boot(noop);
    const r = await request({ url: s.url, path: '/linkdir/secret.txt' });
    expect(r.status).toBe(404);
    expect(r.body).not.toContain('TOP-SECRET');
  });

  it('does not follow a file symlink that points outside distDir', async (ctx) => {
    if (!trySymlink(path.join(fixture.root, 'secret.txt'), path.join(fixture.dist, 'link.txt'), 'file')) ctx.skip();
    const s = await boot(noop);
    const r = await request({ url: s.url, path: '/link.txt' });
    expect(r.status).toBe(404);
    expect(r.body).not.toContain('TOP-SECRET');
  });

  it('does not serve a visible symlink whose target is a dotfile', async (ctx) => {
    if (!trySymlink(path.join(fixture.dist, '.hidden'), path.join(fixture.dist, 'visible.txt'), 'file')) ctx.skip();
    const s = await boot(noop);
    const r = await request({ url: s.url, path: '/visible.txt' });
    expect(r.status).toBe(404);
    expect(r.body).not.toContain('dot');
  });

  it('404 for 8.3-style segments (~digit), even when such a file exists', async () => {
    fs.writeFileSync(path.join(fixture.dist, 'ENV~1'), 'short');
    fs.writeFileSync(path.join(fixture.dist, 'a~1.txt'), 'short');
    const s = await boot(noop);
    for (const p of ['/ENV~1', '/a~1.txt', '/env~2', '/assets/%7E1']) {
      const r = await request({ url: s.url, path: p });
      expect(r.status, p).toBe(404);
      expect(r.body, p).not.toContain('short');
    }
  });

  it.runIf(process.platform === 'win32')('serves the site when distDir has another drive-letter case', async () => {
    const lower = fixture.dist[0]!.toLowerCase() + fixture.dist.slice(1);
    const upper = fixture.dist[0]!.toUpperCase() + fixture.dist.slice(1);
    const mixed = lower.replace(/\\[^\\]+$/, (m) => m.toUpperCase());
    for (const dir of [lower, upper, mixed, lower.replace(/\\/g, '/')]) {
      started = await startServer({ distDir: dir, port: 0, runSource: noop });
      for (const [route, status] of [['/', 200], ['/assets/app.js', 200], ['/../secret.txt', 404], ['/..%5csecret.txt', 404]] as const) {
        const r = await request({ url: started.url, path: route });
        expect(r.status, `${dir} ${route}`).toBe(status);
        expect(r.body).not.toContain('TOP-SECRET');
      }
      await started.close();
      started = undefined;
    }
  });

  it('follows a symlink that stays inside distDir', async (ctx) => {
    try {
      fs.symlinkSync(path.join(fixture.dist, 'assets', 'app.js'), path.join(fixture.dist, 'alias.js'), 'file');
    } catch {
      ctx.skip();
    }
    const s = await boot(noop);
    const r = await request({ url: s.url, path: '/alias.js' });
    expect(r.status).toBe(200);
    expect(r.body).toBe('console.log(1)');
  });
});

describe('POST /search: access', () => {
  it('403 without token, bad host or bad origin; never calls the runner', async () => {
    let calls = 0;
    const s = await boot(async () => {
      calls++;
    });
    const r = await request({
      url: s.url,
      method: 'POST',
      path: '/search',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(VALID),
    });
    expect(r.status).toBe(403);
    expect(r.body).toBe('');
    expect((await post(VALID, { Host: 'evil.example' })).status).toBe(403);
    expect((await post(VALID, { Origin: 'https://evil.example' })).status).toBe(403);
    expect(calls).toBe(0);
  });

  it('405 for GET /search', async () => {
    await boot(noop);
    const r = await request({ url: started!.url, path: '/search', headers: auth() });
    expect(r.status).toBe(405);
  });

  it('415 unless Content-Type is application/json', async () => {
    await boot(noop);
    for (const ct of ['text/plain', 'application/x-www-form-urlencoded']) {
      expect((await post(VALID, { 'Content-Type': ct })).status, ct).toBe(415);
    }
    const ok = await post(VALID, { 'Content-Type': 'application/json; charset=utf-8' });
    expect(ok.status).toBe(200);
  });

  it('413 when the declared body is larger than 16 KB', async () => {
    let calls = 0;
    await boot(async () => {
      calls++;
    });
    const r = await post({ ...VALID, zone: 'x'.repeat(17 * 1024) });
    expect(r.status).toBe(413);
    expect(calls).toBe(0);
  });

  it('413 when a chunked body (no Content-Length) goes over 16 KB', async () => {
    await boot(noop);
    const status = await new Promise<number>((resolve, reject) => {
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          method: 'POST',
          path: '/search',
          headers: { 'X-Engine-Token': started!.token, 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' },
          agent: false,
        },
        (res) => {
          resolve(res.statusCode ?? 0);
          res.resume();
        },
      );
      req.on('error', reject);
      req.write('{"zone":"' + 'a'.repeat(10 * 1024));
      req.write('a'.repeat(10 * 1024));
      req.end('"}');
    });
    expect(status).toBe(413);
  });

  it('accepts a body of exactly 16 KB', async () => {
    await boot(noop);
    const base = JSON.stringify(VALID);
    const r = await post(base + ' '.repeat(16 * 1024 - base.length), {}, true);
    expect(r.status).toBe(200);
  });
});

describe('POST /search: validation', () => {
  const cases: Array<[string, unknown]> = [
    ['not an object (array)', []],
    ['null', null],
    ['no titles', { ...VALID, titles: [] }],
    ['11 titles', { ...VALID, titles: Array.from({ length: 11 }, (_, i) => `t${i}`) }],
    ['titles not an array', { ...VALID, titles: 'x' }],
    ['non-string title', { ...VALID, titles: [1] }],
    ['blank title', { ...VALID, titles: ['   '] }],
    ['61-char title', { ...VALID, titles: ['a'.repeat(61)] }],
    ['missing sourceIds', { ...VALID, sourceIds: undefined }],
    ['empty sourceIds', { ...VALID, sourceIds: [] }],
    ['unknown source', { ...VALID, sourceIds: ['apec'] }],
    ['known and unknown source', { ...VALID, sourceIds: ['free-work', 'apec'] }],
    ['non-string source', { ...VALID, sourceIds: [3] }],
    ['maxPerSource 0', { ...VALID, maxPerSource: 0 }],
    ['maxPerSource 201', { ...VALID, maxPerSource: 201 }],
    ['maxPerSource 1.5', { ...VALID, maxPerSource: 1.5 }],
    ['maxPerSource string', { ...VALID, maxPerSource: '20' }],
    ['zone not a string', { ...VALID, zone: 5 }],
    ['zone 81 chars', { ...VALID, zone: 'z'.repeat(81) }],
    ['missing zone', { ...VALID, zone: undefined }],
  ];
  for (const [name, body] of cases) {
    it(`400: ${name}`, async () => {
      let calls = 0;
      await boot(async () => {
        calls++;
      });
      const r = await post(body);
      expect(r.status).toBe(400);
      expect(calls).toBe(0);
    });
  }

  it('400 on invalid JSON and on an empty body', async () => {
    await boot(noop);
    expect((await post('{nope', {}, true)).status).toBe(400);
    expect((await post('', {}, true)).status).toBe(400);
  });

  it('400 when no source list was given at all', async () => {
    started = await startServer({ distDir: fixture.dist, port: 0, runSource: noop });
    const r = await request({
      url: started.url,
      method: 'POST',
      path: '/search',
      headers: { 'X-Engine-Token': started.token, 'Content-Type': 'application/json' },
      body: JSON.stringify(VALID),
    });
    expect(r.status).toBe(400);
  });

  it('boundary values pass and the runner receives the trimmed, de-duplicated request', async () => {
    const seen: unknown[] = [];
    await boot(async (_id, req) => {
      seen.push(req);
    });
    const body = {
      titles: ['  a  ', 'b'.repeat(60)],
      sourceIds: ['free-work', 'other', 'free-work'],
      maxPerSource: 200,
      zone: 'z'.repeat(80),
      extra: 'dropped',
    };
    expect((await post(body)).status).toBe(200);
    const expectedReq = { titles: ['a', 'b'.repeat(60)], sourceIds: ['free-work', 'other'], maxPerSource: 200, zone: 'z'.repeat(80) };
    expect(seen).toEqual([expectedReq, expectedReq]);
    const ten = await post({ ...VALID, titles: Array.from({ length: 10 }, (_, i) => `t${i}`), maxPerSource: 1, zone: '' });
    expect(ten.status).toBe(200);
  });
});

describe('POST /search: hardening', () => {
  it('each runner gets its own copy of the request arrays', async () => {
    const seen: string[][] = [];
    await boot(async (_id, req) => {
      seen.push([...req.titles]);
      req.titles.push('INJECTED');
      req.titles[0] = 'CHANGED';
      req.sourceIds.length = 0;
    });
    const r = await post({ ...VALID, titles: ['Architecte'], sourceIds: ['free-work', 'other'] });
    expect(r.status).toBe(200);
    expect(seen).toEqual([['Architecte'], ['Architecte']]);
  });

  it('caps string lengths in listings (exact values)', async () => {
    await boot(async (id, _req, emit) => {
      const big = (n: number) => 'x'.repeat(n);
      emit({
        type: 'listing',
        listing: {
          ...makeListing('i'.repeat(300), id),
          title: big(300),
          company: big(300),
          via: big(300),
          location: big(300),
          postedAt: big(300),
          description: big(9000),
          url: 'https://e.co/' + big(487),
        },
      });
      emit({ type: 'listing', listing: { ...makeListing('2', id), url: 'https://e.co/' + big(488) } });
    });
    const events = parseSse((await post(VALID)).body);
    const l = (events[0] as Extract<EngineEvent, { type: 'listing' }>).listing;
    expect(l.id).toBe('i'.repeat(200));
    expect(l.title).toBe('x'.repeat(200));
    expect(l.company).toBe('x'.repeat(120));
    expect(l.via).toBe('x'.repeat(120));
    expect(l.location).toBe('x'.repeat(120));
    expect(l.postedAt).toBe('x'.repeat(40));
    expect(l.description).toBe('x'.repeat(6000));
    expect(l.url).toBe('https://e.co/' + 'x'.repeat(487));
    expect((events[1] as Extract<EngineEvent, { type: 'listing' }>).listing.url).toBeUndefined();
  });

  it('drops a client that stays stalled (backpressure), aborting the runners and freeing the slot', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, label: `S${i}` }));
    let signal: AbortSignal | undefined;
    started = await startServer({
      distDir: fixture.dist,
      port: 0,
      sources: ids,
      stallTimeoutMs: 200,
      runSource: async (id, _req, emit, sig) => {
        signal = sig;
        const description = 'd'.repeat(6000);
        for (let i = 0; i < 200 && !sig.aborted; i++) {
          emit({ type: 'listing', listing: { ...makeListing(`${id}-${i}`, id), description } });
        }
      },
    });
    port = Number(new URL(started.url).port);
    const sock = net.connect({ host: '127.0.0.1', port });
    sock.on('error', () => {});
    sock.pause();
    await new Promise<void>((r) => sock.once('connect', () => r()));
    const body = JSON.stringify({ titles: ['a'], sourceIds: ids.map((i) => i.id), maxPerSource: 200, zone: '' });
    sock.write(
      [
        'POST /search HTTP/1.1',
        `Host: 127.0.0.1:${port}`,
        `X-Engine-Token: ${started.token}`,
        'Content-Type: application/json',
        `Content-Length: ${Buffer.byteLength(body)}`,
        '',
        body,
      ].join('\r\n'),
    );
    await until(() => signal?.aborted === true, 8000);
    await until(async () => (await post({ ...VALID, sourceIds: ['s0'], maxPerSource: 1 })).status === 200, 5000);
    sock.destroy();
  }, 20000);

  it('a new search waits for the previous runner to settle', async () => {
    const log: string[] = [];
    let call = 0;
    await boot(
      async (id, _req, emit) => {
        const n = ++call;
        log.push(`start ${n}`);
        emit({ type: 'source_started', sourceId: id });
        if (n === 1) await new Promise((r) => setTimeout(r, 150));
        log.push(`end ${n}`);
      },
      { searchTimeoutMs: 30 },
    );
    const first = await post(VALID);
    expect(parseSse(first.body).at(-1)).toEqual({ type: 'done' });
    expect(log).toEqual(['start 1']);
    const second = await post(VALID);
    expect(second.status).toBe(200);
    expect(log).toEqual(['start 1', 'end 1', 'start 2', 'end 2']);
  });

  it('the wait for a stuck runner is capped', async () => {
    let call = 0;
    const starts: number[] = [];
    await boot(
      async () => {
        starts.push(++call);
        if (call === 1) await new Promise(() => {});
      },
      { searchTimeoutMs: 20, settleWaitMs: 150 },
    );
    await post(VALID);
    const t0 = Date.now();
    const r = await post(VALID);
    const waited = Date.now() - t0;
    expect(r.status).toBe(200);
    expect(starts).toEqual([1, 2]);
    expect(waited).toBeGreaterThanOrEqual(140);
    expect(waited).toBeLessThan(3000);
  });
});

describe('POST /search: streaming', () => {
  it('streams the five events in order as SSE frames', async () => {
    const l1 = makeListing('1', 'free-work');
    const l2 = makeListing('2', 'free-work');
    await boot(async (id, _req, emit) => {
      emit({ type: 'source_started', sourceId: id });
      emit({ type: 'listing', listing: l1 });
      emit({ type: 'listing', listing: l2 });
      emit({ type: 'source_done', sourceId: id, count: 2 });
    });
    const r = await post(VALID);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('text/event-stream; charset=utf-8');
    expect(r.headers['cache-control']).toBe('no-cache, no-transform');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(Object.keys(r.headers).filter((h) => h.startsWith('access-control-'))).toEqual([]);
    const expected: EngineEvent[] = [
      { type: 'source_started', sourceId: 'free-work' },
      { type: 'listing', listing: l1 },
      { type: 'listing', listing: l2 },
      { type: 'source_done', sourceId: 'free-work', count: 2 },
      { type: 'done' },
    ];
    expect(r.body).toBe(expected.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
    expect(parseSse(r.body)).toEqual(expected);
  });

  it('runs the requested sources one after the other, then a single done', async () => {
    const order: string[] = [];
    await boot(async (id, _req, emit) => {
      order.push(`start ${id}`);
      emit({ type: 'source_started', sourceId: id });
      await new Promise((r) => setTimeout(r, 20));
      emit({ type: 'source_done', sourceId: id, count: 0 });
      order.push(`end ${id}`);
    });
    const r = await post({ ...VALID, sourceIds: ['other', 'free-work'] });
    expect(order).toEqual(['start other', 'end other', 'start free-work', 'end free-work']);
    expect(parseSse(r.body)).toEqual([
      { type: 'source_started', sourceId: 'other' },
      { type: 'source_done', sourceId: 'other', count: 0 },
      { type: 'source_started', sourceId: 'free-work' },
      { type: 'source_done', sourceId: 'free-work', count: 0 },
      { type: 'done' },
    ]);
  });

  it('a throwing runner becomes source_error changed, the others continue, then done', async () => {
    await boot(async (id, _req, emit) => {
      emit({ type: 'source_started', sourceId: id });
      if (id === 'free-work') throw new Error('boom: secret detail');
      emit({ type: 'source_done', sourceId: id, count: 0 });
    });
    const r = await post({ ...VALID, sourceIds: ['free-work', 'other'] });
    expect(r.status).toBe(200);
    expect(r.body).not.toContain('boom');
    expect(parseSse(r.body)).toEqual([
      { type: 'source_started', sourceId: 'free-work' },
      { type: 'source_error', sourceId: 'free-work', reason: 'changed' },
      { type: 'source_started', sourceId: 'other' },
      { type: 'source_done', sourceId: 'other', count: 0 },
      { type: 'done' },
    ]);
    expect((await request({ url: started!.url, path: '/ping', headers: auth() })).status).toBe(200);
  });

  it('a runner that throws synchronously or rejects with a non-Error is contained too', async () => {
    await boot(((id: string) => {
      if (id === 'free-work') throw 'sync string';
      return Promise.reject(undefined);
    }) as unknown as SourceRunner);
    const r = await post({ ...VALID, sourceIds: ['free-work', 'other'] });
    expect(parseSse(r.body)).toEqual([
      { type: 'source_error', sourceId: 'free-work', reason: 'changed' },
      { type: 'source_error', sourceId: 'other', reason: 'changed' },
      { type: 'done' },
    ]);
  });

  it('drops malformed events, foreign source ids, runner-sent done and extra fields', async () => {
    const good = makeListing('1', 'free-work');
    await boot(async (_id, _req, emit) => {
      const e = emit as (x: unknown) => void;
      e({ type: 'source_started', sourceId: 'other' });
      e({ type: 'listing', listing: { ...good, sourceId: 'other' } });
      e({ type: 'done' });
      e({ type: 'whatever' });
      e(null);
      e('string');
      e(42);
      e({ type: 'listing' });
      e({ type: 'listing', listing: { id: 1 } });
      e({ type: 'listing', listing: { ...good, contract: 'bogus' } });
      e({ type: 'listing', listing: { ...good, lang: 'de' } });
      e({ type: 'listing', listing: { ...good, title: 5 } });
      e({ type: 'source_done', sourceId: 'free-work', count: -1 });
      e({ type: 'source_done', sourceId: 'free-work', count: 1.5 });
      e({ type: 'source_error', sourceId: 'free-work', reason: 'meltdown' });
      e({ type: 'source_started', sourceId: 'free-work', evil: '<script>' });
      e({ type: 'listing', listing: { ...good, sneaky: 'x', rate: { min: 1, unit: 'day', currency: 'EUR', z: 1 } } });
      e({ type: 'listing', listing: { ...good, id: '2', url: 'javascript:alert(1)' } }); // non-web url dropped
      e({ type: 'listing', listing: { ...good, id: '3', url: 'https://example.com/m/3' } });
      e({ type: 'source_done', sourceId: 'free-work', count: 1, extra: true });
    });
    const events = parseSse((await post(VALID)).body);
    expect(events).toEqual([
      { type: 'source_started', sourceId: 'free-work' },
      { type: 'listing', listing: { ...good, rate: { min: 1, unit: 'day', currency: 'EUR' } } },
      { type: 'listing', listing: { ...good, id: '2' } },
      { type: 'listing', listing: { ...good, id: '3', url: 'https://example.com/m/3' } },
      { type: 'source_done', sourceId: 'free-work', count: 1 },
      { type: 'done' },
    ]);
  });

  it('stops forwarding listings beyond maxPerSource', async () => {
    await boot(async (id, _req, emit) => {
      for (let i = 0; i < 5; i++) emit({ type: 'listing', listing: makeListing(String(i), id) });
    });
    const events = parseSse((await post({ ...VALID, maxPerSource: 2 })).body);
    expect(events.map((e) => e.type)).toEqual(['listing', 'listing', 'done']);
  });

  it('events emitted after the search has ended are ignored', async () => {
    let late: ((e: EngineEvent) => void) | undefined;
    await boot(async (id, _req, emit) => {
      late = emit;
      emit({ type: 'source_started', sourceId: id });
    });
    const r = await post(VALID);
    expect(parseSse(r.body)).toEqual([{ type: 'source_started', sourceId: 'free-work' }, { type: 'done' }]);
    expect(() => late!({ type: 'source_done', sourceId: 'free-work', count: 0 })).not.toThrow();
  });

  it('aborts the runner signal when the client closes the connection', async () => {
    let signal: AbortSignal | undefined;
    let abortedSeen = false;
    await boot(async (id, _req, emit, sig) => {
      signal = sig;
      emit({ type: 'source_started', sourceId: id });
      await new Promise<void>((resolve) => {
        sig.addEventListener('abort', () => {
          abortedSeen = true;
          resolve();
        });
      });
    });
    let req!: http.ClientRequest;
    await new Promise<void>((resolve) => {
      req = openSearch(resolve);
    });
    expect(signal!.aborted).toBe(false);
    req.destroy();
    await until(() => abortedSeen);
    expect(signal!.aborted).toBe(true);
  });

  it('one search at a time (409); the slot is freed when it ends', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let hold = true;
    await boot(async (id, _req, emit) => {
      emit({ type: 'source_started', sourceId: id });
      if (hold) await gate;
    });
    const first = post(VALID);
    await until(async () => (await post(VALID)).status === 409);
    release();
    const done = await first;
    expect(done.status).toBe(200);
    expect(parseSse(done.body).at(-1)).toEqual({ type: 'done' });
    hold = false;
    expect((await post(VALID)).status).toBe(200);
  });

  it('the slot is freed when the client hangs up', async () => {
    let aborted = false;
    let hold = true;
    await boot(async (id, _req, emit, sig) => {
      emit({ type: 'source_started', sourceId: id });
      if (!hold) return;
      await new Promise<void>((resolve) =>
        sig.addEventListener('abort', () => {
          aborted = true;
          resolve();
        }),
      );
    });
    const req = openSearch();
    await until(async () => (await post(VALID)).status === 409);
    req.destroy();
    await until(() => aborted);
    hold = false;
    await until(async () => (await post(VALID)).status === 200);
  });

  it('the request timeout aborts the runners (configurable for tests)', async () => {
    let signal: AbortSignal | undefined;
    await boot(
      async (id, _req, emit, sig) => {
        signal = sig;
        emit({ type: 'source_started', sourceId: id });
        await new Promise<void>((resolve) => sig.addEventListener('abort', () => resolve()));
      },
      { searchTimeoutMs: 50 },
    );
    const r = await post({ ...VALID, sourceIds: ['free-work', 'other'] });
    expect(signal!.aborted).toBe(true);
    expect(parseSse(r.body)).toEqual([
      { type: 'source_started', sourceId: 'free-work' },
      { type: 'source_error', sourceId: 'free-work', reason: 'timeout' },
      { type: 'done' },
    ]);
  });

  it('the default timeout is 10 minutes', () => {
    expect(SEARCH_TIMEOUT_MS).toBe(10 * 60 * 1000);
  });

  it('a runner that ignores the abort cannot hold the search past the timeout', async () => {
    await boot(
      async () => {
        await new Promise(() => {});
      },
      { searchTimeoutMs: 50, settleWaitMs: 50 },
    );
    const r = await post(VALID);
    expect(parseSse(r.body).at(-1)).toEqual({ type: 'done' });
    expect((await post(VALID)).status).toBe(200);
  });
});

describe('close()', () => {
  it('aborts a running search, ends open connections and resolves', async () => {
    let signal: AbortSignal | undefined;
    const s = await boot(async (id, _req, emit, sig) => {
      signal = sig;
      emit({ type: 'source_started', sourceId: id });
      await new Promise<void>((resolve) => sig.addEventListener('abort', () => resolve()));
    });
    const pending = post(VALID).catch(() => null);
    await until(() => signal !== undefined);
    await s.close();
    expect(signal!.aborted).toBe(true);
    await pending;
    await expect(request({ url: s.url, path: '/ping', headers: { 'X-Engine-Token': s.token } })).rejects.toThrow();
    started = undefined;
  });

  it('does not wait for a client that stalls in the middle of a request', async () => {
    const s = await boot(noop);
    const sock = net.connect({ host: '127.0.0.1', port });
    sock.on('error', () => {});
    sock.resume();
    await new Promise<void>((r) => sock.once('connect', () => r()));
    const head = [
      'POST /search HTTP/1.1',
      `Host: 127.0.0.1:${port}`,
      `X-Engine-Token: ${s.token}`,
      'Content-Type: application/json',
      'Content-Length: 500',
      '',
      '{"titles"',
    ].join('\r\n');
    sock.write(head);
    await new Promise((r) => setTimeout(r, 100));
    expect(sock.destroyed).toBe(false);
    const closed = new Promise<void>((r) => sock.once('close', () => r()));
    await s.close();
    await closed;
    started = undefined;
  }, 3000);

  it('closes idle keep-alive connections without hanging', async () => {
    const s = await boot(noop);
    const agent = new http.Agent({ keepAlive: true });
    await new Promise<void>((resolve, reject) => {
      http
        .get(`${s.url}/`, { agent }, (res) => {
          res.resume();
          res.on('end', resolve);
        })
        .on('error', reject);
    });
    await s.close();
    agent.destroy();
    started = undefined;
  });
});
