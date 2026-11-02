// Smoke test of the unpacked extension in a real Chromium (Playwright persistent context).
//   node extension/smoke/smoke.mjs
// Uses Playwright from engine/node_modules (npm --prefix engine install; npx --prefix engine playwright install chromium).
//
// NO real third-party site is contacted: the https addresses the extension opens are answered
// by context.route() with a local page, so nothing leaves the machine. What is checked:
// bridge + background wiring, the pinned origin, refusals, the user-gesture guard, the arm
// step, and the honest "no_permission" when the user has not granted the sites.
// NOT checked here: the native permission prompt (cannot be automated), reading of a real
// logged-in page.
import { createRequire } from 'node:module';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(here, '..');
const require = createRequire(path.resolve(here, '../../engine/package.json'));
const { chromium } = require('playwright');

const PORT = 4173; // pinned in manifest.json (Vite preview)
const PAGE = `<!doctype html><meta charset="utf-8"><title>panel</title>
<button id="go">go</button><pre id="out"></pre>
<script>
const pending = new Map();
addEventListener('message', (e) => {
  const d = e.data;
  if (e.source !== window || !d || d.channel !== 'cvpanel-extension' || d.dir !== 'res') return;
  pending.get(d.id)?.(d.response); pending.delete(d.id);
});
window.ask = (payload) => new Promise((resolve) => {
  const id = Math.random().toString(36).slice(2);
  pending.set(id, resolve);
  postMessage({ channel: 'cvpanel-extension', dir: 'req', id, payload }, location.origin);
  setTimeout(() => resolve({ timeout: true }), 8000);
});
</script>`;

const server = http.createServer((_req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(PAGE);
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cvpanel-ext-'));
const results = [];
const ok = (name, cond, detail) => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  ${JSON.stringify(detail)}`}`);
};

const ctx = await chromium.launchPersistentContext(userDataDir, {
  channel: process.env.SMOKE_CHANNEL || 'chromium',
  headless: true, // new headless, which (unlike the headless shell) loads extensions
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
});
try {
  // Nothing may reach the real sites: answer them locally.
  await ctx.route(/^https:\/\/(?!127\.0\.0\.1)/, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>' + 'Mission Android freelance Paris. '.repeat(20) + '</body></html>' }),
  );

  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/`);

  const ping = await page.evaluate(() => window.ask({ type: 'ping' }));
  ok('ping answered by the real extension', ping?.type === 'pong' && ping.version === 1, ping);
  ok('sites not granted yet (honest)', ping?.granted === false, ping);

  const badShape = await page.evaluate(() => window.ask({ type: 'open', tabs: 'x' }));
  ok('malformed message refused', badShape?.error === 'bad_request', badShape);

  // open without a click: refused
  const noGesture = await page.evaluate(() =>
    window.ask({ type: 'open', tabs: [{ sourceId: 'indeed', url: 'https://fr.indeed.com/jobs?q=android' }] }),
  );
  ok('open without a user click refused', noGesture?.error === 'needs_user_gesture', noGesture);

  // open with a real click
  await page.evaluate(() => {
    document.getElementById('go').addEventListener('click', async () => {
      window.__opened = await window.ask({
        type: 'open',
        tabs: [
          { sourceId: 'indeed', url: 'https://fr.indeed.com/jobs?q=android' },
          { sourceId: 'evil', url: 'https://evil.example/' },
          { sourceId: 'acct', url: 'https://www.linkedin.com/messaging/' },
        ],
      });
    });
  });
  const tabsBefore = ctx.pages().length;
  await page.click('#go');
  await page.waitForFunction(() => window.__opened !== undefined);
  const opened = await page.evaluate(() => window.__opened);
  ok(
    'open: allowed address opened, evil host and account path refused',
    opened?.tabs?.[0]?.status === 'opened' && opened.tabs[1]?.reason === 'host_not_allowed' && opened.tabs[2]?.reason === 'path_not_allowed',
    opened,
  );
  await new Promise((r) => setTimeout(r, 800));
  ok('exactly one new tab', ctx.pages().length === tabsBefore + 1, ctx.pages().length);

  // read before arm: refused
  const early = await page.evaluate(() => window.ask({ type: 'read', sourceId: 'indeed' }));
  ok('read before the click on "read" refused', early?.error === 'not_armed', early);

  await page.evaluate(() => {
    document.getElementById('go').onclick = async () => {
      window.__armed = await window.ask({ type: 'arm' });
    };
  });
  await page.click('#go');
  await page.waitForFunction(() => window.__armed !== undefined);
  const read = await page.evaluate(() => window.ask({ type: 'read', sourceId: 'indeed' }));
  ok('read without granted site access says no_permission (nothing read)', read?.status === 'no_permission' && read.text === undefined, read);

  const foreign = await page.evaluate(() => window.ask({ type: 'read', sourceId: 'not-opened' }));
  ok('a source the extension did not open is not tracked', foreign?.status === 'not_tracked', foreign);
} finally {
  await ctx.close();
  server.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
}
const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
