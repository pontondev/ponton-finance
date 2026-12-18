// @ts-check
// Persistent event log for the spike. Survives app relaunches (localStorage) so the report shows
// what happened across cold launches. Everything passes through redact() before it is stored.

export const MAX_ENTRIES = 400;

/**
 * Strip anything that looks like a credential or an email address.
 * Google access tokens start "ya29.", refresh tokens "1//", auth codes "4/".
 */
export function redact(text) {
  return String(text)
    .replace(/ya29\.[\w.-]+/g, '[access-token]')
    .replace(/\b1\/\/[\w.-]+/g, '[refresh-token]')
    .replace(/\b4\/[\w.-]{10,}/g, '[auth-code]')
    .replace(/GOCSPX-[\w-]+/g, '[client-secret]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]');
}

/** @param {{ getItem(k: string): string | null, setItem(k: string, v: string): void }} storage */
export function createLog(storage, key = 'ponton.spike.log', now = () => new Date()) {
  const load = () => {
    try {
      const parsed = JSON.parse(storage.getItem(key) ?? '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  return {
    entries: load,
    /** @param {'info'|'ok'|'warn'|'error'|'launch'} level */
    add(level, message) {
      const entries = load();
      entries.push({ t: now().toISOString(), level, message: redact(message) });
      storage.setItem(key, JSON.stringify(entries.slice(-MAX_ENTRIES)));
    },
    clear() {
      storage.setItem(key, '[]');
    },
  };
}

/** Seconds with one decimal, e.g. 2.3 */
export function secondsSince(startMs, endMs) {
  return Math.round((endMs - startMs) / 100) / 10;
}

/** Plain-text report the owner pastes back. Contains no tokens, ids or emails. */
export function formatReport(env, entries) {
  const lines = [
    'Ponton Phase 0 spike report',
    `version: ${env.version}`,
    `generated: ${env.generatedAt}`,
    `standalone (Home Screen/Dock app): ${env.standalone}`,
    `user agent: ${env.userAgent}`,
    `redirect URI: ${env.redirectUri}`,
    '',
    ...entries.map((e) => `${e.t}  ${e.level.toUpperCase().padEnd(6)} ${e.message}`),
  ];
  return redact(lines.join('\n'));
}
