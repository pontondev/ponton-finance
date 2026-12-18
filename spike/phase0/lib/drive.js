// @ts-check
// Minimal Google Drive v3 REST client for the spike. Network goes through an injected fetch.

export const FOLDER_MIME = 'application/vnd.google-apps.folder';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const FILE_FIELDS = 'id,name,version,modifiedTime,headRevisionId,md5Checksum,ownedByMe,shared,parents,lastModifyingUser(me)';

export class DriveError extends Error {
  /** @param {number} status @param {string} message @param {string} [reason] */
  constructor(status, message, reason) {
    super(`Drive ${status}: ${message}`);
    this.status = status;
    this.reason = reason;
  }
}

/** Escape a value for use inside a single-quoted Drive query string. */
export function escapeQuery(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/** Query for non-trashed items by exact name, optionally only folders and/or only inside a parent. */
export function nameQuery(name, { folder = false, parentId = null } = {}) {
  const parts = [`name = '${escapeQuery(name)}'`, 'trashed = false'];
  if (folder) parts.push(`mimeType = '${FOLDER_MIME}'`);
  if (parentId) parts.push(`'${escapeQuery(parentId)}' in parents`);
  return parts.join(' and ');
}

/** multipart/related body for files.create with JSON metadata and a text payload. */
export function buildMultipartBody(metadata, content, contentType, boundary) {
  return [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${contentType}`,
    '',
    content,
    `--${boundary}--`,
    '',
  ].join('\r\n');
}

/** Prefer a folder the user owns; otherwise the first shared one. */
export function pickVaultFolder(files) {
  if (!files || files.length === 0) return null;
  return files.find((f) => f.ownedByMe) ?? files[0];
}

/** Changes whose file currently sits directly in `parentId` (not removed, not trashed). */
export function changesInFolder(changes, parentId) {
  return (changes ?? []).filter(
    (c) => !c.removed && c.file && !c.file.trashed && Array.isArray(c.file.parents) && c.file.parents.includes(parentId),
  );
}

/**
 * @param {{ getToken: () => string | null, fetchImpl?: typeof fetch }} opts
 */
export function createDrive({ getToken, fetchImpl = globalThis.fetch.bind(globalThis) }) {
  async function call(url, init = {}) {
    const token = getToken();
    if (!token) throw new DriveError(401, 'not signed in', 'noToken');
    const res = await fetchImpl(url, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      let message = res.statusText || 'request failed';
      let reason;
      try {
        const body = await res.json();
        message = body?.error?.message ?? message;
        reason = body?.error?.errors?.[0]?.reason ?? body?.error?.status;
      } catch { /* non-JSON error body */ }
      throw new DriveError(res.status, message, reason);
    }
    return res;
  }

  const json = async (url, init) => (await call(url, init)).json();

  return {
    call,
    about: () => json(`${API}/about?fields=${encodeURIComponent('user(me,permissionId)')}`),

    /** Search everything the user can see (My Drive + Shared with me). */
    find: (q, fields = 'files(id,name,ownedByMe,shared,parents,modifiedTime)') =>
      json(`${API}/files?${new URLSearchParams({ q, fields, pageSize: '50', spaces: 'drive' })}`)
        .then((r) => r.files ?? []),

    createFolder: (name, parentId) =>
      json(`${API}/files?fields=${encodeURIComponent(FILE_FIELDS)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parentId ? { parents: [parentId] } : {}) }),
      }),

    createText: (name, parentId, content, contentType = 'application/json') => {
      const boundary = `ponton-${Math.random().toString(36).slice(2)}`;
      return json(`${UPLOAD}/files?uploadType=multipart&fields=${encodeURIComponent(FILE_FIELDS)}`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: buildMultipartBody({ name, parents: [parentId], mimeType: contentType }, content, contentType, boundary),
      });
    },

    /** Replace file content. `extraHeaders` lets the spike probe If-Match handling. */
    updateText: (fileId, content, contentType = 'application/json', extraHeaders = {}) =>
      call(`${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=${encodeURIComponent(FILE_FIELDS)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': contentType, ...extraHeaders },
        body: content,
      }),

    readText: async (fileId) => (await call(`${API}/files/${encodeURIComponent(fileId)}?alt=media`)).text(),

    meta: (fileId, fields = FILE_FIELDS) => call(`${API}/files/${encodeURIComponent(fileId)}?fields=${encodeURIComponent(fields)}`),

    startPageToken: () => json(`${API}/changes/startPageToken?supportsAllDrives=true`).then((r) => r.startPageToken),

    /** One page of changes. Caller loops on nextPageToken until newStartPageToken appears. */
    listChanges: (pageToken) =>
      json(`${API}/changes?${new URLSearchParams({
        pageToken,
        pageSize: '100',
        spaces: 'drive',
        includeRemoved: 'true',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
        fields: 'nextPageToken,newStartPageToken,changes(fileId,removed,time,file(name,mimeType,parents,trashed))',
      })}`),
  };
}
