// @ts-check
// Phase 0 feasibility spike — see docs/adr/0003-google-auth-method.md and docs/phase0/TEST-PLAN.md.
// Throwaway code: dependency-free so it can be deployed as static files with no build step.

import {
  DRIVE_SCOPE, REVOKE_ENDPOINT, TOKEN_ENDPOINT, buildCodeAuthUrl, buildImplicitAuthUrl, codeExchangeBody,
  expiresAtFrom, isTokenUsable, parseCodeResponse, parseImplicitResponse, redirectUriFor, refreshBody,
} from './lib/oauth.js';
import { codeChallengeS256, randomString } from './lib/pkce.js';
import { DriveError, changesInFolder, createDrive, nameQuery, pickVaultFolder } from './lib/drive.js';
import { createLog, formatReport, secondsSince } from './lib/log.js';

const VERSION = 'spike-0.1.0';
const K = {
  config: 'ponton.spike.config', // { clientId, clientSecret } — client secret only used by method C
  session: 'ponton.spike.session', // sessionStorage: { method, accessToken, expiresAt }
  refresh: 'ponton.spike.refresh', // localStorage: method C refresh token (experiment, see ADR-0003)
  pending: 'ponton.spike.pending', // localStorage: in-flight redirect { method, state, verifier?, startedAt }
  ids: 'ponton.spike.ids', // localStorage: { ponton, inbox, pontonOwned }
  changeToken: 'ponton.spike.changeToken',
};

// ADR-0005: no header-level frame protection on GitHub Pages, so refuse to run framed.
if (window.top !== window.self) {
  document.body.textContent = 'Ponton cannot run inside a frame.';
  throw new Error('framed');
}

const log = createLog(localStorage);
/** @param {string} id */
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const readJson = (store, key) => {
  try { return JSON.parse(store.getItem(key) ?? 'null'); } catch { return null; }
};
const writeJson = (store, key, value) => store.setItem(key, JSON.stringify(value));
const secsFrom = (startMs) => secondsSince(startMs, Date.now());

const standalone = window.matchMedia('(display-mode: standalone)').matches
  || /** @type {any} */ (navigator).standalone === true;
const redirectUri = redirectUriFor(location);

/** @type {{ clientId: string, clientSecret: string }} */
let config = { clientId: '', clientSecret: '', ...(readJson(localStorage, K.config) ?? {}) };
/** @type {{ method: string, accessToken: string, expiresAt: number } | null} */
let session = readJson(sessionStorage, K.session);
let busy = false;

const drive = createDrive({ getToken: () => (isTokenUsable(session, Date.now()) ? session.accessToken : null) });

// ---------------------------------------------------------------- session

function setSession(method, accessToken, expiresIn) {
  session = { method, accessToken, expiresAt: expiresAtFrom(Date.now(), expiresIn) };
  writeJson(sessionStorage, K.session, session);
  render();
}

function clearSession(reason) {
  session = null;
  sessionStorage.removeItem(K.session);
  if (reason) log.add('warn', reason);
  render();
}

async function postForm(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  return { res, data };
}

// ---------------------------------------------------------------- method A: GIS token client (popup)

/** @type {any} */ let gisClient = null;
/** @type {Promise<void> | null} */ let gisLoading = null;
let gisTapAt = 0;
/** @type {number | undefined} */ let gisWatchdog;

function loadGis() {
  if (!config.clientId) return Promise.resolve();
  if (gisLoading) return gisLoading;
  const t0 = Date.now();
  gisLoading = new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => {
      initGis();
      log.add('info', `A: Google Identity Services library loaded in ${secsFrom(t0)}s`);
      render();
      resolve();
    };
    s.onerror = () => {
      log.add('error', 'A: Google Identity Services library failed to load (network or CSP)');
      gisLoading = null;
      resolve();
    };
    document.head.append(s);
  });
  return gisLoading;
}

function initGis() {
  const google = /** @type {any} */ (window).google;
  gisClient = google.accounts.oauth2.initTokenClient({
    client_id: config.clientId,
    scope: DRIVE_SCOPE,
    prompt: '',
    callback: (resp) => {
      window.clearTimeout(gisWatchdog);
      if (resp.error) {
        log.add('error', `A: Google returned "${resp.error}" ${secsFrom(gisTapAt)}s after tap`);
        return;
      }
      setSession('A', resp.access_token, Number(resp.expires_in));
      log.add('ok', `A (GIS popup): signed in ${secsFrom(gisTapAt)}s after tap; token lifetime ${resp.expires_in}s`);
    },
    error_callback: (err) => {
      window.clearTimeout(gisWatchdog);
      log.add('error', `A: popup error "${err?.type ?? 'unknown'}" ${secsFrom(gisTapAt)}s after tap`);
    },
  });
}

function signInA() {
  if (!gisClient) {
    log.add('warn', 'A: library not loaded yet. Wait a second and tap again.');
    loadGis();
    return;
  }
  gisTapAt = Date.now();
  log.add('info', 'A: tap → requestAccessToken (popup)');
  // Must run synchronously inside the tap handler, or the popup is blocked.
  gisClient.requestAccessToken({ prompt: '' });
  window.clearTimeout(gisWatchdog);
  gisWatchdog = window.setTimeout(() => {
    log.add('warn', 'A: no response 60s after tap. The popup flow probably cannot return to this app.');
  }, 60_000);
}

// ---------------------------------------------------------------- method B: implicit redirect

function signInB() {
  const state = randomString(16);
  writeJson(localStorage, K.pending, { method: 'B', state, startedAt: Date.now() });
  log.add('info', 'B: tap → full-page redirect to Google');
  location.assign(buildImplicitAuthUrl({ clientId: config.clientId, redirectUri, state }));
}

// ---------------------------------------------------------------- method C: code + PKCE + refresh token

async function signInC() {
  if (!config.clientSecret) {
    log.add('warn', 'C: paste the OAuth client secret in Setup first (method C only).');
    return;
  }
  const state = randomString(16);
  const verifier = randomString(32);
  const codeChallenge = await codeChallengeS256(verifier);
  writeJson(localStorage, K.pending, { method: 'C', state, verifier, startedAt: Date.now() });
  log.add('info', 'C: tap → redirect to Google (code + PKCE, offline access)');
  location.assign(buildCodeAuthUrl({ clientId: config.clientId, redirectUri, state, codeChallenge }));
}

async function exchangeCode(code, pending) {
  try {
    const { res, data } = await postForm(TOKEN_ENDPOINT, codeExchangeBody({
      clientId: config.clientId, clientSecret: config.clientSecret, code, codeVerifier: pending.verifier, redirectUri,
    }));
    if (!res.ok) {
      log.add('error', `C: code exchange failed (${res.status} ${data.error ?? ''} ${data.error_description ?? ''})`);
      return;
    }
    if (data.refresh_token) localStorage.setItem(K.refresh, data.refresh_token);
    setSession('C', data.access_token, data.expires_in);
    log.add('ok', `C (code+PKCE): signed in ${secsFrom(pending.startedAt)}s after tap; refresh token ${data.refresh_token ? 'stored on device' : 'NOT returned'}; access token lifetime ${data.expires_in}s`);
  } catch (e) {
    log.add('error', `C: code exchange request failed (${e?.name}: ${e?.message}). If this is a TypeError, Google's token endpoint probably blocked the browser request (CORS).`);
  }
}

/** Silent renewal with the stored refresh token. Returns true on success. */
async function refreshSilently(trigger) {
  const refreshToken = localStorage.getItem(K.refresh);
  if (!refreshToken || !config.clientId || !config.clientSecret) return false;
  const t0 = Date.now();
  try {
    const { res, data } = await postForm(TOKEN_ENDPOINT, refreshBody({
      clientId: config.clientId, clientSecret: config.clientSecret, refreshToken,
    }));
    if (!res.ok) {
      log.add('error', `C: silent refresh on ${trigger} failed (${res.status} ${data.error ?? ''})`);
      if (data.error === 'invalid_grant') {
        localStorage.removeItem(K.refresh);
        log.add('warn', 'C: refresh token expired or revoked (the 7-day Testing limit, or a revoke). Sign in with C again.');
      }
      return false;
    }
    setSession('C', data.access_token, data.expires_in);
    log.add('ok', `C: silent refresh on ${trigger} took ${secsFrom(t0)}s with no tap`);
    return true;
  } catch (e) {
    log.add('error', `C: silent refresh request failed (${e?.name}: ${e?.message})`);
    return false;
  }
}

// ---------------------------------------------------------------- launch / redirect handling

/** Returns true if this launch was a return from Google (handled, successfully or not). */
async function handleRedirectReturn() {
  const implicit = parseImplicitResponse(location.hash);
  const codeResp = parseCodeResponse(location.search);
  if (!implicit && !codeResp) return false;
  history.replaceState(null, '', redirectUri); // strip the token/code from the address bar
  const pending = readJson(localStorage, K.pending);
  localStorage.removeItem(K.pending);
  const method = implicit ? 'B' : 'C';
  const resp = implicit ?? codeResp;

  if (!pending || pending.method !== method) {
    log.add('error', `${method}: returned from Google but the pending sign-in record is missing. Storage was probably split between the browser and the Home Screen app.`);
    return true;
  }
  if (resp.state !== pending.state) {
    log.add('error', `${method}: state mismatch, response rejected`);
    return true;
  }
  if (resp.error) {
    log.add('error', `${method}: Google returned "${resp.error}" ${secsFrom(pending.startedAt)}s after tap`);
    return true;
  }
  if (implicit) {
    setSession('B', implicit.accessToken, implicit.expiresIn);
    log.add('ok', `B (redirect): signed in ${secsFrom(pending.startedAt)}s after tap; token lifetime ${implicit.expiresIn}s; returned into ${standalone ? 'the Home Screen app' : 'a browser tab'}`);
  } else {
    await exchangeCode(codeResp.code, pending);
  }
  return true;
}

async function recoverSessionAtLaunch() {
  if (isTokenUsable(session, Date.now())) {
    const mins = Math.round((session.expiresAt - Date.now()) / 60000);
    log.add('ok', `Session survived: ${session.method} token from sessionStorage still valid (${mins} min left), no re-auth needed`);
    return;
  }
  if (session) clearSession('Session token found but expired');
  else log.add('info', 'No session token at launch (expected after iOS discards the app)');
  await refreshSilently('launch');
}

let hiddenAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  const away = hiddenAt ? secsFrom(hiddenAt) : 0;
  log.add('info', `Returned to foreground after ${away}s (same page, not a relaunch)`);
  if (!isTokenUsable(session, Date.now())) {
    if (session) clearSession('Token expired while in background');
    await refreshSilently('foreground');
  }
  if (isTokenUsable(session, Date.now()) && localStorage.getItem(K.changeToken)) {
    await step('Inbox check', () => checkInbox('foreground'));
  }
  render();
});

// ---------------------------------------------------------------- Drive experiments

function requireIds() {
  const ids = readJson(localStorage, K.ids);
  if (!ids?.ponton || !ids?.inbox) throw new Error('Run step 1 (set up Ponton folder) first');
  return ids;
}

async function step(name, fn) {
  if (!isTokenUsable(session, Date.now())) {
    log.add('warn', `${name}: sign in first`);
    render();
    return;
  }
  busy = true;
  render();
  try {
    await fn();
  } catch (e) {
    if (e instanceof DriveError && e.status === 401) clearSession('Drive returned 401: token expired or revoked. Sign in again.');
    log.add('error', `${name} failed: ${e?.message ?? e}`);
  } finally {
    busy = false;
    render();
  }
}

async function setupFolders() {
  const t0 = Date.now();
  const about = await drive.about();
  log.add('ok', `Drive reachable (about.get ok, user permissionId present: ${!!about?.user?.permissionId})`);
  const matches = await drive.find(nameQuery('Ponton', { folder: true }));
  let ponton = pickVaultFolder(matches);
  if (ponton) {
    log.add('ok', `Found Ponton folder: ${ponton.ownedByMe ? 'owned by me' : 'SHARED WITH ME (household test)'}; ${matches.length} folder(s) named Ponton visible`);
  } else {
    ponton = await drive.createFolder('Ponton', null);
    log.add('ok', 'Created Ponton folder in My Drive');
  }
  let inbox = pickVaultFolder(await drive.find(nameQuery('Inbox', { folder: true, parentId: ponton.id })));
  if (inbox) {
    log.add('ok', 'Found Ponton/Inbox');
  } else {
    inbox = await drive.createFolder('Inbox', ponton.id);
    log.add('ok', 'Created Ponton/Inbox');
  }
  writeJson(localStorage, K.ids, { ponton: ponton.id, inbox: inbox.id, pontonOwned: !!ponton.ownedByMe });
  log.add('info', `Step 1 done in ${secsFrom(t0)}s`);
}

async function findVault(ids) {
  return (await drive.find(nameQuery('vault.json', { parentId: ids.ponton }), 'files(id,name)'))[0] ?? null;
}

async function writeAndReadVault() {
  const ids = requireIds();
  const t0 = Date.now();
  const existing = await findVault(ids);
  let prior = null;
  if (existing) {
    try { prior = JSON.parse(await drive.readText(existing.id)); } catch { prior = null; }
  }
  const now = new Date().toISOString();
  const next = {
    schemaVersion: 0, // 0 = spike format; Phase 1 defines schema v1
    vaultId: prior?.vaultId ?? crypto.randomUUID(),
    createdWithAppVersion: prior?.createdWithAppVersion ?? VERSION,
    createdAt: prior?.createdAt ?? now,
    spike: {
      writes: (prior?.spike?.writes ?? 0) + 1,
      lastWriteAt: now,
      lastWriteFrom: standalone ? 'home-screen-app' : 'browser',
    },
  };
  const content = `${JSON.stringify(next, null, 2)}\n`;
  const meta = existing
    ? await (await drive.updateText(existing.id, content)).json()
    : await drive.createText('vault.json', ids.ponton, content);
  const readBack = await drive.readText(meta.id);
  const same = readBack === content;
  log.add(same ? 'ok' : 'error', `vault.json ${existing ? 'updated' : 'created'} and read back in ${secsFrom(t0)}s: content ${same ? 'matches' : 'DIFFERS'}; Drive version ${meta.version}; write #${next.spike.writes}; last modified by me: ${meta.lastModifyingUser?.me ?? 'unknown'}`);
}

async function startWatching() {
  requireIds();
  const token = await drive.startPageToken();
  localStorage.setItem(K.changeToken, token);
  log.add('ok', 'Watching Drive changes from now on. Add a test file to Ponton/Inbox in the Google Drive app, then come back here.');
}

async function checkInbox(trigger) {
  const ids = requireIds();
  let token = localStorage.getItem(K.changeToken);
  if (!token) {
    log.add('warn', 'Inbox check: run step 3 (start watching) first');
    return;
  }
  const t0 = Date.now();
  const all = [];
  for (let page = 0; page < 50; page++) {
    const res = await drive.listChanges(token);
    all.push(...(res.changes ?? []));
    if (res.nextPageToken) {
      token = res.nextPageToken;
    } else {
      token = res.newStartPageToken;
      break;
    }
  }
  if (token) localStorage.setItem(K.changeToken, token);
  const hits = changesInFolder(all, ids.inbox);
  const names = hits.map((c) => `"${c.file.name}"`).join(', ');
  log.add(hits.length ? 'ok' : 'info', `Inbox check (${trigger}): ${all.length} change(s) across Drive, ${hits.length} in Ponton/Inbox${hits.length ? `: ${names}` : ''}; ${secsFrom(t0)}s`);
}

async function probeIfMatch() {
  const ids = requireIds();
  const vault = await findVault(ids);
  if (!vault) throw new Error('Run step 2 (write vault.json) first');
  const metaRes = await drive.meta(vault.id);
  const etag = metaRes.headers.get('ETag');
  const before = await metaRes.json();
  log.add('info', `If-Match probe: ETag header readable by the app: ${etag ? 'yes' : 'no'}; version before: ${before.version}`);
  const content = await drive.readText(vault.id); // rewrite identical content, so the probe is harmless
  try {
    await drive.updateText(vault.id, content, 'application/json', { 'If-Match': '"ponton-stale-etag-probe"' });
    const after = await (await drive.meta(vault.id)).json();
    log.add('warn', `If-Match probe: Drive ACCEPTED a write with a stale If-Match (version ${before.version} → ${after.version}). No compare-and-swap; sync must re-check the version after each write.`);
  } catch (e) {
    if (e instanceof DriveError && e.status === 412) {
      log.add('ok', 'If-Match probe: Drive REJECTED the stale If-Match with 412. Compare-and-swap is available.');
      if (etag) {
        await drive.updateText(vault.id, content, 'application/json', { 'If-Match': etag });
        log.add('ok', 'If-Match probe: a write with the current ETag succeeded.');
      }
    } else if (e instanceof TypeError) {
      log.add('warn', `If-Match probe: blocked before reaching Drive (${e.message}). The If-Match header is probably not allowed by CORS.`);
    } else {
      throw e;
    }
  }
}

// ---------------------------------------------------------------- sign-out and housekeeping

function simulateColdLaunch() {
  clearSession('Simulated cold launch: session token cleared (stored refresh token, if any, kept)');
  refreshSilently('simulated cold launch').then(render);
}

async function signOutAndRevoke() {
  for (const token of [localStorage.getItem(K.refresh), session?.accessToken]) {
    if (!token) continue;
    try { await postForm(REVOKE_ENDPOINT, new URLSearchParams({ token }).toString()); } catch { /* best effort */ }
  }
  localStorage.removeItem(K.refresh);
  clearSession();
  log.add('info', 'Signed out and revoked the grant. The next sign-in will show the consent screen.');
}

function buildReport() {
  return formatReport(
    { version: VERSION, generatedAt: new Date().toISOString(), standalone, userAgent: navigator.userAgent, redirectUri },
    log.entries(),
  );
}

async function copyReport() {
  const text = buildReport();
  const area = /** @type {HTMLTextAreaElement} */ ($('report-text'));
  area.value = text;
  area.hidden = false;
  try {
    await navigator.clipboard.writeText(text);
    $('report-status').textContent = 'Copied. Paste it into the chat.';
  } catch {
    area.select();
    $('report-status').textContent = 'Copy blocked. Select the text below and copy it manually.';
  }
}

// ---------------------------------------------------------------- UI

function render() {
  const usable = isTokenUsable(session, Date.now());
  const status = $('status');
  if (usable && session) {
    const mins = Math.max(0, Math.round((session.expiresAt - Date.now()) / 60000));
    status.textContent = `Signed in (method ${session.method}) · token ~${mins} min left`;
    status.dataset.state = 'ok';
  } else {
    status.textContent = localStorage.getItem(K.refresh) ? 'Not signed in (C refresh token stored)' : 'Not signed in';
    status.dataset.state = 'off';
  }
  $('mode').textContent = standalone ? 'Home Screen app' : 'Browser tab';
  $('version').textContent = VERSION;
  $('origin').textContent = location.origin;
  $('redirect').textContent = redirectUri;

  const hasClient = !!config.clientId;
  for (const id of ['signin-a', 'signin-b', 'signin-c']) /** @type {HTMLButtonElement} */ ($(id)).disabled = !hasClient || busy;
  for (const el of document.querySelectorAll('[data-needs-token]')) /** @type {HTMLButtonElement} */ (el).disabled = !usable || busy;

  const list = $('log');
  list.replaceChildren(
    ...log.entries().slice(-80).reverse().map((e) => {
      const li = document.createElement('li');
      li.dataset.level = e.level;
      const time = document.createElement('time');
      time.textContent = new Date(e.t).toLocaleTimeString();
      li.append(time, document.createTextNode(` ${e.message}`));
      return li;
    }),
  );
}

function bind() {
  const idInput = /** @type {HTMLInputElement} */ ($('client-id'));
  const secretInput = /** @type {HTMLInputElement} */ ($('client-secret'));
  idInput.value = config.clientId;
  secretInput.value = config.clientSecret;
  $('save-config').addEventListener('click', () => {
    const changedId = idInput.value.trim() !== config.clientId;
    config = { clientId: idInput.value.trim(), clientSecret: secretInput.value.trim() };
    writeJson(localStorage, K.config, config);
    log.add('info', `Setup saved (client ID set: ${!!config.clientId}; client secret set: ${!!config.clientSecret})`);
    if (changedId) { gisClient = null; gisLoading = null; }
    loadGis();
    render();
  });
  $('signin-a').addEventListener('click', signInA);
  $('signin-b').addEventListener('click', signInB);
  $('signin-c').addEventListener('click', () => { signInC(); });
  $('cold-launch').addEventListener('click', simulateColdLaunch);
  $('sign-out').addEventListener('click', () => { signOutAndRevoke(); });
  $('run-all').addEventListener('click', () => step('Steps 1–3', async () => {
    await setupFolders();
    await writeAndReadVault();
    await startWatching();
  }));
  $('step-1').addEventListener('click', () => step('Step 1', setupFolders));
  $('step-2').addEventListener('click', () => step('Step 2', writeAndReadVault));
  $('step-3').addEventListener('click', () => step('Step 3', startWatching));
  $('step-4').addEventListener('click', () => step('Step 4', () => checkInbox('manual')));
  $('step-5').addEventListener('click', () => step('Step 5', probeIfMatch));
  $('copy-report').addEventListener('click', () => { copyReport(); });
  $('clear-log').addEventListener('click', () => { log.clear(); render(); });
  window.setInterval(render, 30_000);
}

async function main() {
  log.add('launch', `Launch: ${standalone ? 'Home Screen app' : 'browser tab'}, ${VERSION}`);
  bind();
  render();
  const returnedFromGoogle = await handleRedirectReturn();
  if (!returnedFromGoogle) await recoverSessionAtLaunch();
  loadGis();
  if (isTokenUsable(session, Date.now()) && localStorage.getItem(K.changeToken)) {
    await step('Inbox check', () => checkInbox('launch'));
  }
  render();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((e) => log.add('warn', `Service worker failed to register: ${e?.message}`));
  }
}

main();
