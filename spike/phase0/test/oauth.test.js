import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DRIVE_SCOPE, buildCodeAuthUrl, buildImplicitAuthUrl, codeExchangeBody, expiresAtFrom,
  isTokenUsable, parseCodeResponse, parseImplicitResponse, redirectUriFor, refreshBody,
} from '../lib/oauth.js';

test('redirectUriFor drops index.html, query and hash', () => {
  assert.equal(
    redirectUriFor({ origin: 'https://example.github.io', pathname: '/ponton-finance/index.html' }),
    'https://example.github.io/ponton-finance/',
  );
  assert.equal(
    redirectUriFor({ origin: 'https://example.github.io', pathname: '/ponton-finance/' }),
    'https://example.github.io/ponton-finance/',
  );
});

test('implicit auth URL carries response_type=token and the drive scope', () => {
  const url = new URL(buildImplicitAuthUrl({ clientId: 'cid', redirectUri: 'https://x/', state: 's1' }));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('response_type'), 'token');
  assert.equal(url.searchParams.get('scope'), DRIVE_SCOPE);
  assert.equal(url.searchParams.get('state'), 's1');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://x/');
});

test('code auth URL requests offline access with PKCE S256 and forced consent', () => {
  const url = new URL(buildCodeAuthUrl({ clientId: 'cid', redirectUri: 'https://x/', state: 's', codeChallenge: 'ch' }));
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.equal(url.searchParams.get('code_challenge'), 'ch');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('prompt'), 'consent');
  const noConsent = new URL(buildCodeAuthUrl({ clientId: 'c', redirectUri: 'r', state: 's', codeChallenge: 'c', forceConsent: false }));
  assert.equal(noConsent.searchParams.has('prompt'), false);
});

test('parseImplicitResponse reads token, expiry and state from the fragment', () => {
  const r = parseImplicitResponse('#state=abc&access_token=TOKEN&token_type=Bearer&expires_in=3599&scope=x');
  assert.deepEqual(r, { accessToken: 'TOKEN', expiresIn: 3599, scope: 'x', state: 'abc', error: null });
});

test('parseImplicitResponse handles errors and non-OAuth fragments', () => {
  assert.equal(parseImplicitResponse('#section-2'), null);
  assert.equal(parseImplicitResponse(''), null);
  assert.equal(parseImplicitResponse('#error=access_denied&state=s').error, 'access_denied');
});

test('parseCodeResponse reads code and state, ignores unrelated queries', () => {
  assert.deepEqual(parseCodeResponse('?state=s&code=4%2Fabc&scope=x'), { code: '4/abc', state: 's', error: null });
  assert.equal(parseCodeResponse('?utm=1'), null);
  assert.equal(parseCodeResponse('?error=access_denied').error, 'access_denied');
});

test('token request bodies are form-encoded with the right grant types', () => {
  const ex = new URLSearchParams(codeExchangeBody({ clientId: 'c', clientSecret: 's', code: '4/x', codeVerifier: 'v', redirectUri: 'https://x/' }));
  assert.equal(ex.get('grant_type'), 'authorization_code');
  assert.equal(ex.get('code_verifier'), 'v');
  assert.equal(ex.get('redirect_uri'), 'https://x/');
  const rf = new URLSearchParams(refreshBody({ clientId: 'c', clientSecret: 's', refreshToken: 'r' }));
  assert.equal(rf.get('grant_type'), 'refresh_token');
  assert.equal(rf.get('refresh_token'), 'r');
});

test('expiresAtFrom subtracts skew and defaults to one hour', () => {
  assert.equal(expiresAtFrom(1000, 3600, 60), 1000 + 3540 * 1000);
  assert.equal(expiresAtFrom(0, null, 60), 3540 * 1000);
  assert.equal(expiresAtFrom(0, 30, 60), 0);
});

test('isTokenUsable checks presence and expiry', () => {
  assert.equal(isTokenUsable(null, 0), false);
  assert.equal(isTokenUsable({ accessToken: 'a', expiresAt: 100 }, 99), true);
  assert.equal(isTokenUsable({ accessToken: 'a', expiresAt: 100 }, 100), false);
  assert.equal(isTokenUsable({ accessToken: '', expiresAt: 100 }, 0), false);
});
