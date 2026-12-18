import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ENTRIES, createLog, formatReport, redact, secondsSince } from '../lib/log.js';

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
}

test('redact removes tokens, codes, secrets and emails', () => {
  const s = redact('a ya29.A0Ab-c_d.e b 1//0gXyz-1 c 4/0AbCdEfGhIjKl d GOCSPX-abc_123 e person@example.com');
  assert.equal(s, 'a [access-token] b [refresh-token] c [auth-code] d [client-secret] e [email]');
});

test('log persists across instances and redacts on write', () => {
  const storage = memoryStorage();
  const fixed = () => new Date('2026-12-18T00:00:00Z');
  createLog(storage, 'k', fixed).add('info', 'token ya29.secret');
  const entries = createLog(storage, 'k', fixed).entries();
  assert.deepEqual(entries, [{ t: '2026-12-18T00:00:00.000Z', level: 'info', message: 'token [access-token]' }]);
});

test('log caps its size and survives corrupt storage', () => {
  const storage = memoryStorage();
  const log = createLog(storage, 'k');
  for (let i = 0; i < MAX_ENTRIES + 5; i++) log.add('info', `e${i}`);
  assert.equal(log.entries().length, MAX_ENTRIES);
  assert.equal(log.entries()[0].message, 'e5');
  storage.setItem('k', '{not json');
  assert.deepEqual(log.entries(), []);
});

test('secondsSince rounds to one decimal', () => {
  assert.equal(secondsSince(0, 2349), 2.3);
});

test('formatReport includes environment and is redacted', () => {
  const text = formatReport(
    { version: 'v', generatedAt: 'g', standalone: true, userAgent: 'UA', redirectUri: 'https://x/' },
    [{ t: 't1', level: 'ok', message: 'hello a@b.co' }],
  );
  assert.match(text, /standalone \(Home Screen\/Dock app\): true/);
  assert.match(text, /t1 {2}OK {5}hello \[email\]/);
});
