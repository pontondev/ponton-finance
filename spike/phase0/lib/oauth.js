// @ts-check
// Google OAuth URL builders and response parsers for the three candidate methods (ADR-0003).
// Pure functions: no DOM, no storage, no network.

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
export const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';

/** Redirect URI = origin + directory path (drops a trailing index.html, query and hash). */
export function redirectUriFor(loc) {
  return loc.origin + loc.pathname.replace(/index\.html$/, '');
}

/** Method B: implicit grant via full-page redirect. */
export function buildImplicitAuthUrl({ clientId, redirectUri, state, scope = DRIVE_SCOPE }) {
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope,
    state,
    include_granted_scopes: 'true',
  });
  return `${AUTH_ENDPOINT}?${p}`;
}

/** Method C: authorization code + PKCE, offline access (refresh token). */
export function buildCodeAuthUrl({ clientId, redirectUri, state, codeChallenge, scope = DRIVE_SCOPE, forceConsent = true }) {
  const p = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope,
    state,
    access_type: 'offline',
    include_granted_scopes: 'true',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  // Google only returns a refresh token on a consent screen; force it for a fresh grant.
  if (forceConsent) p.set('prompt', 'consent');
  return `${AUTH_ENDPOINT}?${p}`;
}

/**
 * Parse the implicit-grant fragment ("#access_token=...&expires_in=3599&state=...").
 * Returns null when the fragment carries no OAuth response.
 */
export function parseImplicitResponse(hash) {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const p = new URLSearchParams(raw);
  if (!p.has('access_token') && !p.has('error')) return null;
  const expiresIn = p.has('expires_in') ? Number(p.get('expires_in')) : null;
  return {
    accessToken: p.get('access_token'),
    expiresIn: Number.isFinite(expiresIn) ? expiresIn : null,
    scope: p.get('scope'),
    state: p.get('state'),
    error: p.get('error'),
  };
}

/** Parse the authorization-code redirect query ("?code=...&state=..."). Null if not an OAuth response. */
export function parseCodeResponse(search) {
  const p = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (!p.has('code') && !p.has('error')) return null;
  return { code: p.get('code'), state: p.get('state'), error: p.get('error') };
}

/** Form body for exchanging an authorization code (Google requires client_secret for Web clients). */
export function codeExchangeBody({ clientId, clientSecret, code, codeVerifier, redirectUri }) {
  return new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    code_verifier: codeVerifier,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  }).toString();
}

/** Form body for refreshing an access token. */
export function refreshBody({ clientId, clientSecret, refreshToken }) {
  return new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  }).toString();
}

/** Absolute expiry in ms, pulled forward by `skewSec` so we renew before Google rejects the token. */
export function expiresAtFrom(nowMs, expiresInSec, skewSec = 60) {
  const secs = typeof expiresInSec === 'number' && expiresInSec > 0 ? expiresInSec : 3600;
  return nowMs + Math.max(0, secs - skewSec) * 1000;
}

/** True if a stored session token exists and has not reached its (skewed) expiry. */
export function isTokenUsable(session, nowMs) {
  return !!session && typeof session.accessToken === 'string' && session.accessToken.length > 0
    && typeof session.expiresAt === 'number' && nowMs < session.expiresAt;
}
