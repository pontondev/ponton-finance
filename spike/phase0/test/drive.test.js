import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DriveError, FOLDER_MIME, buildMultipartBody, changesInFolder, createDrive, escapeQuery, nameQuery, pickVaultFolder,
} from '../lib/drive.js';

test('escapeQuery escapes quotes and backslashes', () => {
  assert.equal(escapeQuery("O'Brien\\x"), "O\\'Brien\\\\x");
});

test('nameQuery builds folder and parent constraints', () => {
  assert.equal(nameQuery('Ponton', { folder: true }), `name = 'Ponton' and trashed = false and mimeType = '${FOLDER_MIME}'`);
  assert.equal(nameQuery('vault.json', { parentId: 'p1' }), "name = 'vault.json' and trashed = false and 'p1' in parents");
});

test('buildMultipartBody produces a well-formed multipart/related body', () => {
  const body = buildMultipartBody({ name: 'a.json' }, '{"x":1}', 'application/json', 'B');
  assert.equal(body, '--B\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{"name":"a.json"}\r\n--B\r\nContent-Type: application/json\r\n\r\n{"x":1}\r\n--B--\r\n');
});

test('pickVaultFolder prefers an owned folder', () => {
  assert.equal(pickVaultFolder([]), null);
  assert.equal(pickVaultFolder([{ id: 'shared', ownedByMe: false }, { id: 'mine', ownedByMe: true }]).id, 'mine');
  assert.equal(pickVaultFolder([{ id: 'shared', ownedByMe: false }]).id, 'shared');
});

test('changesInFolder keeps only live files directly in the folder', () => {
  const changes = [
    { fileId: '1', removed: false, file: { name: 'a', parents: ['inbox'] } },
    { fileId: '2', removed: true },
    { fileId: '3', removed: false, file: { name: 'b', parents: ['other'] } },
    { fileId: '4', removed: false, file: { name: 'c', parents: ['inbox'], trashed: true } },
  ];
  assert.deepEqual(changesInFolder(changes, 'inbox').map((c) => c.fileId), ['1']);
  assert.deepEqual(changesInFolder(undefined, 'inbox'), []);
});

function fakeFetch(responder) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return responder(url, init);
  };
  fn.calls = calls;
  return fn;
}
const jsonResponse = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('drive client sends the bearer token and parses JSON', async () => {
  const fetchImpl = fakeFetch(() => jsonResponse(200, { startPageToken: '42' }));
  const drive = createDrive({ getToken: () => 'TKN', fetchImpl });
  assert.equal(await drive.startPageToken(), '42');
  assert.equal(fetchImpl.calls[0].init.headers.Authorization, 'Bearer TKN');
});

test('drive client refuses to call without a token', async () => {
  const drive = createDrive({ getToken: () => null, fetchImpl: fakeFetch(() => jsonResponse(200, {})) });
  await assert.rejects(drive.about(), (e) => e instanceof DriveError && e.status === 401 && e.reason === 'noToken');
});

test('drive client maps API errors to DriveError with reason', async () => {
  const fetchImpl = fakeFetch(() => jsonResponse(412, { error: { message: 'Precondition Failed', errors: [{ reason: 'conditionNotMet' }] } }));
  const drive = createDrive({ getToken: () => 'T', fetchImpl });
  await assert.rejects(drive.updateText('f1', '{}', 'application/json', { 'If-Match': '"x"' }), (e) => {
    assert.equal(e.status, 412);
    assert.equal(e.reason, 'conditionNotMet');
    return true;
  });
  assert.equal(fetchImpl.calls[0].init.method, 'PATCH');
  assert.equal(fetchImpl.calls[0].init.headers['If-Match'], '"x"');
  assert.match(fetchImpl.calls[0].url, /upload\/drive\/v3\/files\/f1\?uploadType=media/);
});

test('listChanges asks for removed items and the fields the spike needs', async () => {
  const fetchImpl = fakeFetch(() => jsonResponse(200, { changes: [], newStartPageToken: '7' }));
  const drive = createDrive({ getToken: () => 'T', fetchImpl });
  const page = await drive.listChanges('5');
  assert.equal(page.newStartPageToken, '7');
  const url = new URL(fetchImpl.calls[0].url);
  assert.equal(url.searchParams.get('pageToken'), '5');
  assert.equal(url.searchParams.get('includeRemoved'), 'true');
  assert.match(url.searchParams.get('fields'), /file\(name,mimeType,parents,trashed\)/);
});
