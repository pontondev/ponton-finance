// Headless smoke test of the spike against a fake Google Drive (Chromium via Playwright).
// Not run in CI (needs Playwright + Chromium). Usage: node spike/phase0/e2e/smoke.mjs
// It checks: page loads under the CSP with no errors; the redirect (B) return path; Drive steps 1-5.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // works with a global install too
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  try {
    const body = await readFile(join(root, path.endsWith('/') ? `${path}index.html` : path));
    res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end('not found'); }
}).listen(0);
const base = `http://localhost:${server.address().port}/`;

// ---- fake Drive
const files = new Map(); let nextId = 1; let version = 0;
const mk = (f) => { const id = `f${nextId++}`; files.set(id, { id, version: 1, ownedByMe: true, parents: [], ...f }); return files.get(id); };
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag' };
const json = (route, status, body, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { ...cors, ...headers }, body: JSON.stringify(body) });
const meta = (f) => ({ id: f.id, name: f.name, version: String(f.version), ownedByMe: f.ownedByMe, parents: f.parents, lastModifyingUser: { me: true } });
let enforceIfMatch = true;

async function driveRoute(route) {
  const req = route.request();
  const url = new URL(req.url());
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' } });
  const p = url.pathname;
  if (p === '/drive/v3/about') return json(route, 200, { user: { me: true, permissionId: 'perm' } });
  if (p === '/drive/v3/changes/startPageToken') return json(route, 200, { startPageToken: '100' });
  if (p === '/drive/v3/changes') {
    const inbox = [...files.values()].find((f) => f.name === 'Inbox');
    const dropped = mk({ name: 'test-drop.txt', parents: [inbox.id] });
    return json(route, 200, { newStartPageToken: '101', changes: [
      { fileId: dropped.id, removed: false, file: { name: dropped.name, parents: dropped.parents } },
      { fileId: 'zz', removed: false, file: { name: 'elsewhere.txt', parents: ['root'] } },
    ] });
  }
  if (p === '/drive/v3/files' && req.method() === 'GET') {
    const q = url.searchParams.get('q');
    const name = /name = '([^']+)'/.exec(q)[1];
    const parent = /'([^']+)' in parents/.exec(q)?.[1];
    return json(route, 200, { files: [...files.values()].filter((f) => f.name === name && (!parent || f.parents.includes(parent))).map(meta) });
  }
  if (p === '/drive/v3/files' && req.method() === 'POST') {
    const b = JSON.parse(req.postData()); return json(route, 200, meta(mk({ name: b.name, parents: b.parents ?? ['root'] })));
  }
  if (p === '/upload/drive/v3/files' && req.method() === 'POST') {
    const body = req.postData();
    const m = JSON.parse(body.split('\r\n')[3]);
    const content = body.split('\r\n\r\n')[2].replace(/\r\n--[^\r\n]+--\r\n$/, '');
    return json(route, 200, meta(mk({ name: m.name, parents: m.parents, content })));
  }
  const idMatch = /files\/([^/?]+)/.exec(p);
  const f = idMatch && files.get(idMatch[1]);
  if (!f) return json(route, 404, { error: { message: 'not found' } });
  const etag = `"v${f.version}"`;
  if (req.method() === 'PATCH') {
    const ifMatch = req.headers()['if-match'];
    if (enforceIfMatch && ifMatch && ifMatch !== etag) return json(route, 412, { error: { message: 'Precondition Failed', errors: [{ reason: 'conditionNotMet' }] } });
    f.content = req.postData(); f.version += 1; return json(route, 200, meta(f));
  }
  if (url.searchParams.get('alt') === 'media') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: f.content });
  return json(route, 200, meta(f), { ETag: etag });
}

const browser = await chromium.launch();
const page = await browser.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/accounts\.google\.com|ERR_|Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
await page.route('https://www.googleapis.com/**', driveRoute);
await page.route('https://accounts.google.com/**', (r) => r.abort()); // GIS is not reachable here

const assert = (cond, msg) => { if (!cond) { problems.push(`ASSERT: ${msg}`); } };
const logText = () => page.locator('#log').innerText();
// Google's redirect back is a full page load; a fragment-only goto would not reload the page.
const returnFromGoogle = async (url) => { await page.goto('about:blank'); await page.goto(url); };

await page.goto(base);
await page.fill('#client-id', 'test-client.apps.googleusercontent.com');
await page.click('#save-config');
assert(await page.isEnabled('#signin-b'), 'sign-in buttons enabled after saving client id');
assert(await page.isDisabled('#step-1'), 'drive steps disabled before sign-in');

// Simulate the return from method B's redirect.
await page.evaluate(() => localStorage.setItem('ponton.spike.pending', JSON.stringify({ method: 'B', state: 'S1', startedAt: Date.now() - 2300 })));
await returnFromGoogle(`${base}#state=S1&access_token=ya29.FAKE_TOKEN&token_type=Bearer&expires_in=3599&scope=x`);
await page.waitForFunction(() => document.getElementById('status').dataset.state === 'ok');
assert(!page.url().includes('access_token'), 'token stripped from the URL');
assert(/B \(redirect\): signed in 2\.\ds after tap/.test(await logText()), 'B sign-in logged with timing');

// A state mismatch must be rejected.
await page.evaluate(() => { sessionStorage.clear(); localStorage.setItem('ponton.spike.pending', JSON.stringify({ method: 'B', state: 'GOOD', startedAt: Date.now() })); });
await returnFromGoogle(`${base}#state=EVIL&access_token=ya29.X&expires_in=3599`);
await page.waitForTimeout(300);
assert(/state mismatch/.test(await logText()), 'state mismatch rejected');
assert(await page.locator('#status').getAttribute('data-state') === 'off', 'no session after state mismatch');

// Sign in again and run the Drive steps.
await page.evaluate(() => localStorage.setItem('ponton.spike.pending', JSON.stringify({ method: 'B', state: 'S2', startedAt: Date.now() })));
await returnFromGoogle(`${base}#state=S2&access_token=ya29.FAKE&expires_in=3599`);
await page.waitForFunction(() => document.getElementById('status').dataset.state === 'ok');
await page.click('#run-all');
await page.waitForFunction(() => /Watching Drive changes/.test(document.getElementById('log').innerText));
let text = await logText();
assert(/Created Ponton folder in My Drive/.test(text), 'Ponton folder created');
assert(/Created Ponton\/Inbox/.test(text), 'Inbox created');
assert(/vault\.json created and read back .* content matches/.test(text), 'vault.json written and verified');

await page.click('#step-2');
await page.waitForFunction(() => /vault\.json updated/.test(document.getElementById('log').innerText));
assert(/write #2/.test(await logText()), 'second write increments counter and keeps vault');

await page.click('#step-4');
await page.waitForFunction(() => /Inbox check \(manual\)/.test(document.getElementById('log').innerText));
assert(/1 in Ponton\/Inbox: "test-drop\.txt"/.test(await logText()), 'inbox change detected, other folders ignored');

await page.click('#step-5');
await page.waitForFunction(() => /If-Match probe: Drive (REJECTED|ACCEPTED)/.test(document.getElementById('log').innerText));
text = await logText();
assert(/REJECTED the stale If-Match/.test(text) && /current ETag succeeded/.test(text), 'If-Match probe: enforcing server');
enforceIfMatch = false;
await page.click('#step-5');
await page.waitForFunction(() => /ACCEPTED a write/.test(document.getElementById('log').innerText));

// Report must not leak tokens.
await page.click('#copy-report');
const report = await page.inputValue('#report-text');
assert(report.length > 200 && !report.includes('ya29.'), 'report generated without tokens');

await page.screenshot({ path: process.env.SHOT ?? '/dev/null', fullPage: true }).catch(() => {});
await browser.close();
server.close();
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('spike smoke test: all checks passed');
