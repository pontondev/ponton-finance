// In-memory fake of the Apps Script services Code.js uses. It models values, rows, folders,
// files and triggers; formatting calls are accepted and ignored. Its purpose is to catch logic
// errors (row math, dedupe across tabs, approve fallback) before the code runs in a real account.
// It cannot prove the real API behaves the same; Phase 0 on-device testing does that.
const crypto = require('node:crypto');

const colToNum = (c) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
function parseA1(a1) {
  const m = /^([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$/.exec(a1);
  if (!m) throw new Error(`fake: bad A1 ${a1}`);
  if (!m[2]) return null; // whole-column range: formatting only
  const r1 = +m[2]; const c1 = colToNum(m[1]);
  const r2 = m[4] ? +m[4] : r1; const c2 = m[3] ? colToNum(m[3]) : c1;
  return { row: r1, col: c1, rows: r2 - r1 + 1, cols: c2 - c1 + 1 };
}

function chain(target) {
  return new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop];
      return () => chain(t); // formatting no-ops: setFontWeight, setNumberFormat, ...
    },
  });
}

class FakeSheet {
  constructor(ss, name) { this.ss = ss; this.name = name; this.cells = []; this.charts = []; this.formulas = {}; }
  getName() { return this.name; }
  setName(n) { this.name = n; return this; }
  getLastRow() {
    for (let r = this.cells.length; r >= 1; r--) {
      if ((this.cells[r - 1] || []).some((v) => v !== '' && v !== undefined && v !== null)) return r;
    }
    return 0;
  }
  get(r, c) { return (this.cells[r - 1] || [])[c - 1] ?? ''; }
  set(r, c, v) { while (this.cells.length < r) this.cells.push([]); this.cells[r - 1][c - 1] = v; }
  getRange(a, b, nr = 1, nc = 1) {
    if (typeof a === 'string') {
      const p = parseA1(a);
      return p ? this.range(p.row, p.col, p.rows, p.cols, a) : chain({});
    }
    return this.range(a, b, nr, nc);
  }
  range(row, col, rows, cols, a1) {
    const sheet = this;
    return chain({
      getSheet: () => sheet,
      getA1Notation: () => a1,
      getValues: () => Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => sheet.get(row + i, col + j))),
      getValue: () => sheet.get(row, col),
      setValues(vals) {
        if (vals.length !== rows || vals[0].length !== cols) throw new Error(`fake: setValues shape ${vals.length}x${vals[0].length} into ${rows}x${cols}`);
        vals.forEach((r, i) => r.forEach((v, j) => sheet.set(row + i, col + j, v)));
        return this;
      },
      setValue(v) { sheet.set(row, col, v); return this; },
      setFormula(f) { sheet.formulas[`${row},${col}`] = f; sheet.set(row, col, `=${f}`); return this; },
      insertCheckboxes() {
        for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) if (sheet.get(row + i, col + j) === '') sheet.set(row + i, col + j, false);
        return this;
      },
    });
  }
  appendRow(values) { const r = this.getLastRow() + 1; values.forEach((v, j) => this.set(r, j + 1, v)); return this; }
  deleteRow(r) { this.cells.splice(r - 1, 1); return this; }
  getCharts() { return this.charts; }
  insertChart(c) { this.charts.push(c); }
  newChart() { return chain({ build: () => ({ chart: true }) }); }
  setFrozenRows() { return this; }
  setColumnWidth() { return this; }
}

class FakeFolder {
  constructor(drive, name, parent) { this.drive = drive; this.name = name; this.parent = parent; this.id = drive.newId(); drive.byId[this.id] = this; }
  getId() { return this.id; }
  getName() { return this.name; }
  children() { return Object.values(this.drive.byId).filter((x) => x.parent === this); }
  iter(list) { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; }
  getFoldersByName(n) { return this.iter(this.children().filter((x) => x instanceof FakeFolder && x.name === n)); }
  getFilesByName(n) { return this.iter(this.children().filter((x) => x instanceof FakeFile && x.name === n)); }
  getFiles() { return this.iter(this.children().filter((x) => x instanceof FakeFile)); }
  createFolder(n) { return new FakeFolder(this.drive, n, this); }
  createFile(n, content, mime) { return new FakeFile(this.drive, n, this, content, mime); }
}

class FakeFile {
  constructor(drive, name, parent, content = '', mime = 'text/csv') { this.drive = drive; this.name = name; this.parent = parent; this.content = content; this.mime = mime; this.id = drive.newId(); drive.byId[this.id] = this; }
  getId() { return this.id; }
  getName() { return this.name; }
  setName(n) { this.name = n; return this; }
  getMimeType() { return this.mime; }
  getBlob() { return { getDataAsString: () => this.content }; }
  getParents() { return FakeFolder.prototype.iter([this.parent]); }
  moveTo(folder) { this.parent = folder; return this; }
}

function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function createFakeGas({ tz = 'Pacific/Honolulu', userEmail = 'owner@example.com' } = {}) {
  let nextId = 1;
  const drive = { byId: {}, newId: () => `id${nextId++}` };
  const root = new FakeFolder(drive, 'My Drive', null);
  const ss = {
    id: 'ss1', sheets: [], tz: 'UTC', toasts: [],
    getId() { return this.id; },
    getSheets() { return this.sheets; },
    getSheetByName(n) { return this.sheets.find((s) => s.name === n) ?? null; },
    insertSheet(n) { const s = new FakeSheet(this, n); this.sheets.push(s); return s; },
    setSpreadsheetTimeZone(z) { this.tz = z; },
    toast(m) { this.toasts.push(m); },
    setActiveSheet() {},
  };
  ss.sheets.push(new FakeSheet(ss, 'Sheet1'));
  const ssFile = new FakeFile(drive, 'Ponton Spike', root, '', 'application/vnd.google-apps.spreadsheet');
  ssFile.id = ss.id; drive.byId[ss.id] = ssFile;

  const props = {};
  const triggers = [];
  const triggerBuilder = (fn) => {
    const t = { fn, kind: null, getHandlerFunction: () => fn };
    const b = chain({
      timeBased: () => { t.kind = 'time'; return b; },
      everyMinutes: (n) => { if (![1, 5, 10, 15, 30].includes(n)) throw new Error('fake: everyMinutes'); return b; },
      forSpreadsheet: () => { t.kind = 'edit'; return b; },
      onEdit: () => b,
      create: () => { triggers.push(t); return t; },
    });
    return b;
  };
  const pad = (n) => String(n).padStart(2, '0');

  const globals = {
    SpreadsheetApp: {
      getActive: () => ss,
      getUi: () => ({ createMenu: () => chain({ addToUi: () => {} }) }),
      newDataValidation: () => chain({ build: () => ({}) }),
    },
    DriveApp: {
      getFileById: (id) => drive.byId[id],
      getFolderById: (id) => drive.byId[id],
      getRootFolder: () => root,
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => props[k] ?? null,
        setProperty: (k, v) => { props[k] = String(v); },
        setProperties: (o) => Object.entries(o).forEach(([k, v]) => { props[k] = String(v); }),
      }),
    },
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    ScriptApp: {
      getProjectTriggers: () => [...triggers],
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: triggerBuilder,
    },
    Session: { getScriptTimeZone: () => tz, getActiveUser: () => ({ getEmail: () => userEmail }) },
    Utilities: {
      parseCsv,
      computeDigest: (_alg, text) => [...crypto.createHash('sha256').update(text, 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b)),
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      // The fake runs in the test process's timezone; tests construct dates the same way Code.js does.
      formatDate: (d, _tz, fmt) => fmt
        .replace('yyyy', d.getFullYear()).replace('MM', pad(d.getMonth() + 1)).replace('dd', pad(d.getDate()))
        .replace('HH', pad(d.getHours())).replace('mm', pad(d.getMinutes())).replace('ss', pad(d.getSeconds())),
    },
    MimeType: { CSV: 'text/csv' },
    Charts: { ChartType: { COLUMN: 'COLUMN' } },
  };
  return { globals, ss, drive, root, props, triggers, ssFile, FakeFolder, FakeFile };
}

module.exports = { createFakeGas };
