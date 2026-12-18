import { test } from 'node:test';
import assert from 'node:assert/strict';
import { base64url, codeChallengeS256, randomString } from '../lib/pkce.js';

test('S256 challenge matches RFC 7636 Appendix B', async () => {
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  assert.equal(await codeChallengeS256(verifier), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

test('base64url has no padding or unsafe characters', () => {
  assert.equal(base64url(new Uint8Array([0xfb, 0xff, 0xfe])), '-__-');
  assert.equal(base64url(new Uint8Array([1])), 'AQ');
});

test('randomString(32) is a valid PKCE verifier (43-128 unreserved chars)', () => {
  const v = randomString(32);
  assert.match(v, /^[A-Za-z0-9\-._~]{43,128}$/);
  assert.notEqual(v, randomString(32));
});
