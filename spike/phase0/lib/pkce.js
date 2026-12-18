// @ts-check
// PKCE helpers (RFC 7636). Pure; works in browsers and Node 22 (globalThis.crypto).

/** @param {Uint8Array} bytes */
export function base64url(bytes) {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Random URL-safe string from `byteLength` random bytes (32 bytes → 43 chars, valid verifier length). */
export function randomString(byteLength = 32, cryptoImpl = globalThis.crypto) {
  const bytes = new Uint8Array(byteLength);
  cryptoImpl.getRandomValues(bytes);
  return base64url(bytes);
}

/** S256 code challenge for a verifier. */
export async function codeChallengeS256(verifier, cryptoImpl = globalThis.crypto) {
  const data = new TextEncoder().encode(verifier);
  const digest = await cryptoImpl.subtle.digest('SHA-256', data);
  return base64url(new Uint8Array(digest));
}
