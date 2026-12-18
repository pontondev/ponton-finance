/**
 * Ponton — Phase 0 feasibility spike (Google Sheets + Apps Script). See docs/phase0/TEST-PLAN.md.
 *
 * Paste this whole file into Extensions → Apps Script (replacing Code.gs), save, run `setup` once.
 * Throwaway code: Phase 1 rebuilds this properly in TypeScript with a build step and full tests.
 *
 * Layout: `setup` first (the editor's Run button defaults to the first function in the file), then
 * PURE FUNCTIONS (no Google services; unit-tested in Node), then the rest of the Apps Script part.
 */

/** ▶ Select this in the function dropdown and click Run, once. Safe to run again. */
function setup() {
  setupImpl_();
}

/* ============================================================== PURE FUNCTIONS */

/**
 * Parse a bank amount string into integer cents. Never uses floating point.
 * Accepts "1,234.56", "$1,234.56", "-12.34", "(12.34)", "12.34-", "+5", "5.", ".5".
 * Throws on anything else (including more than 2 decimals).
 */
function parseAmountToCents(input) {
  if (typeof input === 'number') input = String(input);
  let s = String(input).trim();
  if (s === '') throw new Error('empty amount');
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1).trim(); }
  if (s.endsWith('-')) { negative = !negative; s = s.slice(0, -1).trim(); }
  if (s.startsWith('-')) { negative = !negative; s = s.slice(1).trim(); } else if (s.startsWith('+')) { s = s.slice(1).trim(); }
  s = s.replace(/^\$/, '').replace(/,/g, '').trim();
  if (s.startsWith('-')) { negative = !negative; s = s.slice(1); } // "$-12.34"
  const m = /^(\d*)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m || (m[1] === '' && (m[2] === undefined || m[2] === ''))) throw new Error(`invalid amount "${input}"`);
  const whole = m[1] === '' ? 0 : Number(m[1]);
  const frac = Number(((m[2] ?? '') + '00').slice(0, 2));
  const cents = whole * 100 + frac;
  if (!Number.isSafeInteger(cents)) throw new Error(`amount out of range "${input}"`);
  return negative && cents !== 0 ? -cents : cents;
}

/** Cents → number for a cell (2 decimals). Display only; never used for further money math. */
function centsToCellNumber(cents) {
  return cents / 100;
}

function isValidYmd(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return false;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  return d <= days;
}

/** Parse a bank date into "YYYY-MM-DD" without any timezone conversion. US M/D/Y or ISO. */
function parsePlainDate(input) {
  const s = String(input).trim();
  let y, m, d, mm;
  if ((mm = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) { y = +mm[1]; m = +mm[2]; d = +mm[3]; }
  else if ((mm = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) { m = +mm[1]; d = +mm[2]; y = +mm[3]; }
  else if ((mm = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(s))) { m = +mm[1]; d = +mm[2]; y = 2000 + +mm[3]; }
  else throw new Error(`unrecognized date "${input}"`);
  if (!isValidYmd(y, m, d)) throw new Error(`invalid date "${input}"`);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Lowercase, drop punctuation, store numbers ("#123") and trailing reference digits; collapse spaces. */
function normalizePayee(payee) {
  return String(payee)
    .toLowerCase()
    .replace(/#\s*\d+/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b\d{3,}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Turn parsed CSV rows (array of string arrays, header first) into transactions.
 * Supports a single Amount column, or Debit/Credit columns. Returns { transactions, errors }.
 */
function parseSimpleCsv(rows) {
  const errors = [];
  const transactions = [];
  const headerIndex = rows.findIndex((r) => r.some((c) => /^\s*(posted |transaction |post )?date\s*$/i.test(c)));
  if (headerIndex < 0) return { transactions, errors: ['no header row with a "Date" column'] };
  const header = rows[headerIndex].map((h) => String(h).trim().toLowerCase());
  const col = (...names) => header.findIndex((h) => names.includes(h));
  const iDate = col('date', 'posted date', 'post date', 'transaction date');
  const iPayee = col('description', 'payee', 'merchant', 'name', 'memo');
  const iAmount = col('amount');
  const iDebit = col('debit', 'withdrawal', 'withdrawals');
  const iCredit = col('credit', 'deposit', 'deposits');
  if (iPayee < 0) errors.push('no Description/Payee column');
  if (iAmount < 0 && (iDebit < 0 || iCredit < 0)) errors.push('no Amount (or Debit + Credit) column');
  if (errors.length) return { transactions, errors };

  rows.slice(headerIndex + 1).forEach((r, k) => {
    const line = headerIndex + k + 2;
    if (r.every((c) => String(c).trim() === '')) return;
    try {
      let cents;
      if (iAmount >= 0) {
        cents = parseAmountToCents(r[iAmount]);
      } else {
        const debit = String(r[iDebit] ?? '').trim();
        const credit = String(r[iCredit] ?? '').trim();
        cents = (credit ? Math.abs(parseAmountToCents(credit)) : 0) - (debit ? Math.abs(parseAmountToCents(debit)) : 0);
      }
      transactions.push({ date: parsePlainDate(r[iDate]), payee: String(r[iPayee]).trim(), cents });
    } catch (e) {
      errors.push(`line ${line}: ${e.message}`);
    }
  });
  return { transactions, errors };
}

/**
 * Fingerprint keys per spec §4.2: account|date|cents|normalized payee|occurrence index.
 * The occurrence index counts identical (date, cents, payee) rows within one statement, so two
 * real $4.75 coffees on the same day stay two rows, while overlapping downloads dedupe.
 */
function fingerprintKeys(account, transactions) {
  const seen = {};
  return transactions.map((t) => {
    const base = [account, t.date, t.cents, normalizePayee(t.payee)].join('|');
    seen[base] = (seen[base] ?? 0) + 1;
    return `${base}|${seen[base]}`;
  });
}

/** Signed byte array (as Apps Script returns) → lowercase hex. */
function bytesToHex(bytes) {
  return bytes.map((b) => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}

/** Split candidates into fresh and duplicate by fingerprint, against existing fingerprints. */
function splitByFingerprint(existing, candidates) {
  const have = new Set(existing);
  const fresh = [];
  const duplicates = [];
  for (const c of candidates) {
    if (have.has(c.fingerprint)) duplicates.push(c);
    else { fresh.push(c); have.add(c.fingerprint); }
  }
  return { fresh, duplicates };
}

const SPIKE_CATEGORIES = ['Income', 'Housing', 'Groceries', 'Dining', 'Transportation', 'Utilities', 'Subscriptions', 'Uncategorized'];

/** Stand-in for the rules engine (Phase 2). */
function categorize(payee) {
  const p = normalizePayee(payee);
  const rules = [
    [/payroll|interest/, 'Income'], [/rent/, 'Housing'], [/grocery/, 'Groceries'],
    [/coffee|restaurant/, 'Dining'], [/gas station/, 'Transportation'], [/electric|water|utility/, 'Utilities'],
    [/streaming/, 'Subscriptions'],
  ];
  for (const [re, cat] of rules) if (re.test(p)) return cat;
  return 'Uncategorized';
}

/** "2026-11-05" → { y, m, d } */
function ymd(plainDate) {
  const [y, m, d] = plainDate.split('-').map(Number);
  return { y, m, d };
}

/* ============================================================== SYNTHETIC SAMPLES */
// Same content as fixtures/phase0/*.csv. File 2 overlaps file 1 (Nov 15–20) to prove dedupe.

const SAMPLE_FILES = {
  'sample-checking-1.csv': [
    'Date,Description,Amount',
    '11/01/2026,PAYROLL DEPOSIT ACME CORP,2500.00',
    '11/02/2026,RENT PAYMENT,-1450.00',
    '11/03/2026,GROCERY MART #123,-86.42',
    '11/05/2026,COFFEE SHOP,-4.75',
    '11/05/2026,COFFEE SHOP,-4.75',
    '11/08/2026,GAS STATION 55,-41.10',
    '11/12/2026,STREAMING SVC,-15.99',
    '11/15/2026,PAYROLL DEPOSIT ACME CORP,2500.00',
    '11/18/2026,"RESTAURANT, DOWNTOWN",-62.30',
    '11/20/2026,ELECTRIC UTILITY,-112.08',
  ].join('\n'),
  'sample-checking-2.csv': [
    'Date,Description,Amount',
    '11/15/2026,PAYROLL DEPOSIT ACME CORP,2500.00',
    '11/18/2026,"RESTAURANT, DOWNTOWN",-62.30',
    '11/20/2026,ELECTRIC UTILITY,-112.08',
    '11/22/2026,GROCERY MART #123,-54.10',
    '11/25/2026,COFFEE SHOP,-5.25',
    '11/25/2026,COFFEE SHOP,-5.25',
    '11/30/2026,INTEREST PAYMENT,0.42',
  ].join('\n'),
};

/* ============================================================== APPS SCRIPT */

const ACCOUNT = 'Spike Checking';
const TAB = { home: 'Home', review: 'Review', tx: 'Transactions', log: 'Log' };
const REVIEW_HEADERS = ['Approve', 'Date', 'Payee', 'Amount', 'Category', 'Account', 'Source file', 'Fingerprint', 'Staged at'];
const TX_HEADERS = ['Date', 'Month', 'Payee', 'Amount', 'Category', 'Account', 'Source file', 'Fingerprint', 'Approved at', 'Approved by'];
const REVIEW_FIRST_ROW = 3; // row 1 = "approve" control, row 2 = headers
const MONEY_FORMAT = '$#,##0.00;-$#,##0.00';
const PROPS = () => PropertiesService.getScriptProperties();

function log_(event, detail, ms, source) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(TAB.log);
  if (!sheet) return;
  sheet.appendRow([new Date(), event, detail ?? '', ms ?? '', source ?? '']);
}

function getOrCreateFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function getOrCreateSheet_(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (sheet) return sheet;
  // A brand-new spreadsheet has one empty sheet: reuse it instead of deleting it.
  const sheets = ss.getSheets();
  if (name === TAB.home && sheets.length === 1 && sheets[0].getLastRow() === 0 && !Object.values(TAB).includes(sheets[0].getName())) {
    return sheets[0].setName(name);
  }
  return ss.insertSheet(name);
}

function setupImpl_() {
  const t0 = Date.now();
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(Session.getScriptTimeZone()); // dates: one timezone for script and sheet

  // Folders: Ponton/ (holding this spreadsheet), Inbox/, Archive/, Samples/
  const file = DriveApp.getFileById(ss.getId());
  const parents = file.getParents();
  const parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  let ponton = parent;
  if (parent.getName() !== 'Ponton') {
    ponton = getOrCreateFolder_(parent, 'Ponton');
    file.moveTo(ponton);
  }
  const inbox = getOrCreateFolder_(ponton, 'Inbox');
  const archive = getOrCreateFolder_(ponton, 'Archive');
  const samples = getOrCreateFolder_(ponton, 'Samples');
  for (const [name, content] of Object.entries(SAMPLE_FILES)) {
    if (!samples.getFilesByName(name).hasNext()) samples.createFile(name, content, MimeType.CSV);
  }
  PROPS().setProperties({ inboxId: inbox.getId(), archiveId: archive.getId() });

  // Tabs
  const home = getOrCreateSheet_(ss, TAB.home);
  const review = getOrCreateSheet_(ss, TAB.review);
  const tx = getOrCreateSheet_(ss, TAB.tx);
  const logSheet = getOrCreateSheet_(ss, TAB.log);

  if (logSheet.getLastRow() === 0) {
    logSheet.getRange(1, 1, 1, 5).setValues([['Time', 'Event', 'Detail', 'ms', 'Source']]).setFontWeight('bold');
    logSheet.setFrozenRows(1);
    logSheet.getRange('A:A').setNumberFormat('yyyy-mm-dd hh:mm:ss');
  }

  if (review.getLastRow() === 0) {
    review.getRange('A1').insertCheckboxes();
    review.getRange('B1').setValue('← tick to approve all ticked rows below').setFontStyle('italic');
    review.getRange(2, 1, 1, REVIEW_HEADERS.length).setValues([REVIEW_HEADERS]).setFontWeight('bold');
    review.setFrozenRows(2);
    review.getRange('H:H').setNumberFormat('@');
    review.getRange('B:B').setNumberFormat('yyyy-mm-dd');
    review.getRange('D:D').setNumberFormat(MONEY_FORMAT);
    review.getRange('I:I').setNumberFormat('yyyy-mm-dd hh:mm');
  }

  if (tx.getLastRow() === 0) {
    tx.getRange(1, 1, 1, TX_HEADERS.length).setValues([TX_HEADERS]).setFontWeight('bold');
    tx.setFrozenRows(1);
    tx.getRange('B:B').setNumberFormat('@');
    tx.getRange('H:H').setNumberFormat('@');
    tx.getRange('A:A').setNumberFormat('yyyy-mm-dd');
    tx.getRange('D:D').setNumberFormat(MONEY_FORMAT);
    tx.getRange('I:I').setNumberFormat('yyyy-mm-dd hh:mm');
  }

  if (home.getLastRow() === 0) {
    home.getRange('A1').setValue('Ponton (Phase 0 spike)').setFontSize(18).setFontWeight('bold');
    home.getRange('A3:A7').setValues([['Process Inbox now'], ['Last Inbox run'], ['Rows waiting in Review'], ['Transactions'], ['Net, all time']]);
    home.getRange('B3').insertCheckboxes();
    home.getRange('B5').setFormula(`=COUNTA(${TAB.review}!H${REVIEW_FIRST_ROW}:H)`);
    home.getRange('B6').setFormula(`=COUNTA(${TAB.tx}!H2:H)`);
    home.getRange('B7').setFormula(`=ROUND(SUM(${TAB.tx}!D2:D), 2)`).setNumberFormat(MONEY_FORMAT);
    home.getRange('D2').setValue('Net by month').setFontWeight('bold');
    home.getRange('D3').setFormula(`=QUERY(${TAB.tx}!B2:D, "select B, sum(D) where B is not null group by B label B 'Month', sum(D) 'Net'", 0)`);
    home.getRange('E:E').setNumberFormat(MONEY_FORMAT);
    home.setColumnWidth(1, 190);
    home.setColumnWidth(2, 170);
  }
  if (home.getCharts().length === 0) {
    home.insertChart(home.newChart()
      .setChartType(Charts.ChartType.COLUMN)
      .addRange(home.getRange('D3:E27'))
      .setNumHeaders(1)
      .setPosition(9, 1, 0, 0)
      .setOption('title', 'Net by month')
      .setOption('legend', { position: 'none' })
      .build());
  }

  // Triggers: replace ours, leave anything else alone
  const ours = ['processInboxTimer', 'handleEdit'];
  ScriptApp.getProjectTriggers().filter((t) => ours.includes(t.getHandlerFunction())).forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('processInboxTimer').timeBased().everyMinutes(5).create();
  ScriptApp.newTrigger('handleEdit').forSpreadsheet(ss).onEdit().create();

  ss.setActiveSheet(home);
  log_('setup', `folders ready (Ponton/Inbox, Archive, Samples); tabs ready; timer every 5 min + edit trigger installed; timezone ${Session.getScriptTimeZone()}`, Date.now() - t0, 'editor');
  ss.toast('Setup done. Move a file from Ponton/Samples into Ponton/Inbox to test.', 'Ponton', 10);
}

/** Simple trigger: adds the menu. Logged so we learn whether it fires in the mobile app. */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Ponton')
    .addItem('Process Inbox now', 'menuProcessInbox')
    .addItem('Approve ticked rows', 'menuApprove')
    .addToUi();
  log_('onOpen', 'menu added (if you see this from your phone, menus work on mobile)', '', 'onOpen');
}

function menuProcessInbox() { runInbox_('menu'); }
function menuApprove() { approveTicked_('menu'); }
function processInboxTimer() { runInbox_('timer'); }

/** Installable onEdit (runs as the owner, for edits by anyone). */
function handleEdit(e) {
  const range = e && e.range;
  if (!range) return;
  const sheet = range.getSheet().getName();
  const a1 = range.getA1Notation();
  const ticked = String(e.value).toUpperCase() === 'TRUE';
  if (sheet === TAB.home && a1 === 'B3' && ticked) {
    log_('edit trigger', 'Home "Process Inbox now" ticked', '', 'checkbox');
    runInbox_('checkbox');
    range.setValue(false);
  } else if (sheet === TAB.review && a1 === 'A1' && ticked) {
    log_('edit trigger', 'Review "approve" control ticked', '', 'checkbox');
    approveTicked_('checkbox');
  }
}

function withLock_(source, fn) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(20000)) {
    log_('skipped', 'another run holds the lock', '', source);
    return;
  }
  try { fn(); } finally { lock.releaseLock(); }
}

function existingFingerprints_() {
  const ss = SpreadsheetApp.getActive();
  const read = (sheet, firstRow) => {
    const last = sheet.getLastRow();
    return last < firstRow ? [] : sheet.getRange(firstRow, 8, last - firstRow + 1, 1).getValues().map((r) => String(r[0])).filter(Boolean);
  };
  return [...read(ss.getSheetByName(TAB.tx), 2), ...read(ss.getSheetByName(TAB.review), REVIEW_FIRST_ROW)];
}

function sha256Hex_(text) {
  return bytesToHex(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)).slice(0, 32);
}

function runInbox_(source) {
  withLock_(source, () => {
    const t0 = Date.now();
    const ss = SpreadsheetApp.getActive();
    const props = PROPS();
    const inbox = DriveApp.getFolderById(props.getProperty('inboxId'));
    const archive = DriveApp.getFolderById(props.getProperty('archiveId'));
    const skipped = JSON.parse(props.getProperty('skippedIds') || '[]');
    const review = ss.getSheetByName(TAB.review);
    let filesSeen = 0;

    const files = inbox.getFiles();
    while (files.hasNext()) {
      const file = files.next();
      if (skipped.includes(file.getId())) continue;
      filesSeen++;
      const name = file.getName();
      const f0 = Date.now();
      if (!/\.csv$/i.test(name) && file.getMimeType() !== MimeType.CSV) {
        skipped.push(file.getId());
        log_('skipped file', `"${name}": not a CSV (the spike only reads CSV); left in Inbox`, '', source);
        continue;
      }
      const text = file.getBlob().getDataAsString().replace(/^\uFEFF/, '');
      const parsed = parseSimpleCsv(Utilities.parseCsv(text));
      if (parsed.errors.length && parsed.transactions.length === 0) {
        skipped.push(file.getId());
        log_('import failed', `"${name}": ${parsed.errors.join('; ')}; left in Inbox`, Date.now() - f0, source);
        continue;
      }
      const keys = fingerprintKeys(ACCOUNT, parsed.transactions);
      const candidates = parsed.transactions.map((t, i) => ({ ...t, fingerprint: sha256Hex_(keys[i]) }));
      const { fresh, duplicates } = splitByFingerprint(existingFingerprints_(), candidates);
      if (fresh.length) {
        const now = new Date();
        const rows = fresh.map((t) => {
          const d = ymd(t.date);
          return [false, new Date(d.y, d.m - 1, d.d), t.payee, centsToCellNumber(t.cents), categorize(t.payee), ACCOUNT, name, t.fingerprint, now];
        });
        const start = Math.max(review.getLastRow() + 1, REVIEW_FIRST_ROW);
        review.getRange(start, 1, rows.length, rows[0].length).setValues(rows);
        review.getRange(start, 1, rows.length, 1).insertCheckboxes();
        review.getRange(start, 5, rows.length, 1).setDataValidation(
          SpreadsheetApp.newDataValidation().requireValueInList(SPIKE_CATEGORIES, true).build());
      }
      const firstDate = parsed.transactions.map((t) => t.date).sort()[0] ?? 'unknown';
      file.setName(`${firstDate.slice(0, 7)}_${name}`);
      file.moveTo(archive);
      const warn = parsed.errors.length ? `; ${parsed.errors.length} line(s) unreadable: ${parsed.errors.slice(0, 3).join('; ')}` : '';
      log_('imported', `"${name}": ${parsed.transactions.length} rows, ${fresh.length} new to Review, ${duplicates.length} duplicates skipped; archived${warn}`, Date.now() - f0, source);
    }
    props.setProperty('skippedIds', JSON.stringify(skipped.slice(-200)));

    // Fallback: if the approve control is ticked but the edit trigger never ran, approve now.
    if (review.getRange('A1').getValue() === true) approveTickedLocked_(source + ' (fallback)');

    ss.getSheetByName(TAB.home).getRange('B4').setValue(`${Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss')} (${source})`);
    if (source !== 'timer' || filesSeen > 0) log_('inbox run', `${filesSeen} file(s) looked at`, Date.now() - t0, source);
  });
}

function approveTicked_(source) {
  withLock_(source, () => approveTickedLocked_(source));
}

function approveTickedLocked_(source) {
  const t0 = Date.now();
  const ss = SpreadsheetApp.getActive();
  const review = ss.getSheetByName(TAB.review);
  const tx = ss.getSheetByName(TAB.tx);
  const last = review.getLastRow();
  const tz = Session.getScriptTimeZone();
  const by = Session.getActiveUser().getEmail() || '(not available)';
  const ticked = [];
  if (last >= REVIEW_FIRST_ROW) {
    const values = review.getRange(REVIEW_FIRST_ROW, 1, last - REVIEW_FIRST_ROW + 1, REVIEW_HEADERS.length).getValues();
    values.forEach((r, i) => { if (r[0] === true) ticked.push({ row: REVIEW_FIRST_ROW + i, r }); });
  }
  if (ticked.length) {
    const now = new Date();
    const rows = ticked.map(({ r }) => [r[1], Utilities.formatDate(r[1], tz, 'yyyy-MM'), r[2], r[3], r[4], r[5], r[6], r[7], now, by]);
    tx.getRange(tx.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
    // Copied to Transactions above, so removing the staged rows loses nothing. Bottom-up keeps row numbers valid.
    ticked.map((t) => t.row).sort((a, b) => b - a).forEach((row) => review.deleteRow(row));
  }
  review.getRange('A1').setValue(false);
  log_('approved', `${ticked.length} row(s) moved to Transactions; approved-by recorded: ${by !== '(not available)'}`, Date.now() - t0, source);
}
