import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { EngineEvent } from '../../src/search/protocol';
import type { Listing } from '../../src/search/types';

export interface Res {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

export function request(opts: {
  url: string;
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<Res> {
  const u = new URL(opts.url);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: u.hostname,
        port: u.port,
        method: opts.method ?? 'GET',
        path: opts.path ?? '/',
        headers: opts.headers,
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
        );
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

export function parseSse(body: string): EngineEvent[] {
  return body
    .split('\n\n')
    .filter((chunk) => chunk.length > 0)
    .map((chunk) => {
      if (!chunk.startsWith('data: ')) throw new Error(`bad SSE frame: ${JSON.stringify(chunk)}`);
      return JSON.parse(chunk.slice('data: '.length)) as EngineEvent;
    });
}

export function makeListing(id: string, sourceId: string): Listing {
  return {
    id,
    sourceId,
    title: `Mission ${id}`,
    contract: 'freelance',
    remote: 'full',
    description: 'desc',
    lang: 'fr',
  };
}

export function makeDist(): { root: string; dist: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-test-'));
  const dist = path.join(root, 'dist');
  fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'secret.txt'), 'TOP-SECRET');
  fs.writeFileSync(path.join(root, 'package.json'), '{"secret":true}');
  fs.writeFileSync(
    path.join(dist, 'index.html'),
    '<!doctype html><html><head><meta charset="utf-8"><title>CV</title></head><body>hi</body></html>',
  );
  fs.writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1)');
  fs.writeFileSync(path.join(dist, 'assets', 'style.css'), 'body{}');
  fs.writeFileSync(path.join(dist, 'data.json'), '{"a":1}');
  fs.writeFileSync(path.join(dist, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  fs.writeFileSync(path.join(dist, 'p.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(dist, 'f.woff2'), Buffer.from([1, 2, 3]));
  fs.writeFileSync(path.join(dist, 'favicon.ico'), Buffer.from([0, 0, 1, 0]));
  fs.writeFileSync(path.join(dist, 'site.webmanifest'), '{"name":"x"}');
  fs.writeFileSync(path.join(dist, '.hidden'), 'dot');
  return { root, dist };
}

export async function until(cond: () => boolean | Promise<boolean>, ms = 3000): Promise<void> {
  const start = Date.now();
  while (!(await cond())) {
    if (Date.now() - start > ms) throw new Error('until: timeout');
    await new Promise((r) => setTimeout(r, 10));
  }
}
