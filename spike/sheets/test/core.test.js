const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const S = require('./load.js');

// Minimal RFC 4180 CSV parser standing in for Apps Script's Utilities.parseCsv.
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
const sha = (s) => S.bytesToHex([...crypto.createHash('sha256').update(s, 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b))).slice(0, 32);

test('parseAmountToCents handles bank formats without floating point', () => {
  const cases = { '1,234.56': 123456, '$1,234.56': 123456, '-12.34': -1234, '(12.34)': -1234, '12.34-': -1234,
    '+5': 500, '5.': 500, '.5': 50, '0.42': 42, '$-7.10': -710, '-0.00': 0, '0.1': 10, '1000000.99': 100000099 };
  for (const [input, cents] of Object.entries(cases)) assert.equal(S.parseAmountToCents(input), cents, input);
  assert.equal(S.parseAmountToCents(-41.1), -4110);
  for (const bad of ['', 'abc', '1.234', '1.2.3', '$', '--5x']) assert.throws(() => S.parseAmountToCents(bad), bad);
});

test('parseAmountToCents never drifts: 0.1 + 0.2 summed in cents is exact', () => {
  assert.equal(S.parseAmountToCents('0.10') + S.parseAmountToCents('0.20'), 30);
});

test('parsePlainDate accepts US and ISO dates and rejects impossible ones', () => {
  assert.equal(S.parsePlainDate('11/05/2026'), '2026-11-05');
  assert.equal(S.parsePlainDate('1/2/2026'), '2026-01-02');
  assert.equal(S.parsePlainDate('2026-11-05'), '2026-11-05');
  assert.equal(S.parsePlainDate('02/29/2028'), '2028-02-29');
  assert.equal(S.parsePlainDate('3/4/26'), '2026-03-04');
  for (const bad of ['02/29/2027', '13/01/2026', '2026-04-31', 'Nov 5', '']) assert.throws(() => S.parsePlainDate(bad), bad);
});

test('normalizePayee strips store numbers and punctuation', () => {
  assert.equal(S.normalizePayee('GROCERY MART #123'), 'grocery mart');
  assert.equal(S.normalizePayee('RESTAURANT, DOWNTOWN'), 'restaurant downtown');
  assert.equal(S.normalizePayee('  Gas   Station 55 '), 'gas station 55');
  assert.equal(S.normalizePayee('PAYPAL *SHOP 402935'), 'paypal shop');
});

test('parseSimpleCsv reads the synthetic fixture', () => {
  const rows = parseCsv(fs.readFileSync(path.join(__dirname, '../../../fixtures/phase0/sample-checking-1.csv'), 'utf8'));
  const { transactions, errors } = S.parseSimpleCsv(rows);
  assert.deepEqual(errors, []);
  assert.equal(transactions.length, 10);
  assert.deepEqual(transactions[8], { date: '2026-11-18', payee: 'RESTAURANT, DOWNTOWN', cents: -6230 });
  assert.equal(transactions.reduce((s, t) => s + t.cents, 0), 500000 - 145000 - 8642 - 475 * 2 - 4110 - 1599 - 6230 - 11208);
});

test('parseSimpleCsv supports Debit/Credit columns, skips blank lines, reports bad lines', () => {
  const { transactions, errors } = S.parseSimpleCsv([
    ['Account export'], ['Posted Date', 'Payee', 'Debit', 'Credit'],
    ['2026-11-01', 'Paycheck', '', '100.00'], ['', '', '', ''], ['2026-11-02', 'Store', '25.50', ''], ['bad', 'X', '1', ''],
  ]);
  assert.deepEqual(transactions.map((t) => t.cents), [10000, -2550]);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /line 6: unrecognized date/);
});

test('parseSimpleCsv explains a file it cannot read', () => {
  assert.deepEqual(S.parseSimpleCsv([['foo', 'bar']]).errors, ['no header row with a "Date" column']);
  assert.match(S.parseSimpleCsv([['Date', 'Amount']]).errors[0], /Description/);
});

test('fingerprint keys keep same-day duplicates distinct but stable across files', () => {
  const t = { date: '2026-11-05', payee: 'COFFEE SHOP', cents: -475 };
  assert.deepEqual(S.fingerprintKeys('A', [t, t]), ['A|2026-11-05|-475|coffee shop|1', 'A|2026-11-05|-475|coffee shop|2']);
});

test('overlapping sample files dedupe to exactly the new rows', () => {
  const load = (n) => S.parseSimpleCsv(parseCsv(fs.readFileSync(path.join(__dirname, '../../../fixtures/phase0', n), 'utf8'))).transactions;
  const withFp = (txs) => S.fingerprintKeys('Spike Checking', txs).map((k, i) => ({ ...txs[i], fingerprint: sha(k) }));
  const first = withFp(load('sample-checking-1.csv'));
  const r1 = S.splitByFingerprint([], first);
  assert.equal(r1.fresh.length, 10);
  const second = withFp(load('sample-checking-2.csv'));
  const r2 = S.splitByFingerprint(first.map((t) => t.fingerprint), second);
  assert.equal(r2.duplicates.length, 3); // Nov 15, 18, 20 overlap
  assert.equal(r2.fresh.length, 4); // Nov 22, two Nov 25 coffees, Nov 30 interest
  // Re-importing the same file twice yields nothing new.
  assert.equal(S.splitByFingerprint(first.map((t) => t.fingerprint), first).fresh.length, 0);
});

test('fixtures on disk match the samples embedded in Code.js', () => {
  for (const [name, content] of Object.entries(S.SAMPLE_FILES)) {
    assert.equal(fs.readFileSync(path.join(__dirname, '../../../fixtures/phase0', name), 'utf8'), `${content}\n`);
  }
});

test('bytesToHex converts signed bytes', () => {
  assert.equal(S.bytesToHex([0, 15, -1, -128, 127]), '000fff807f');
});

test('categorize maps sample payees and falls back to Uncategorized', () => {
  assert.equal(S.categorize('PAYROLL DEPOSIT ACME CORP'), 'Income');
  assert.equal(S.categorize('GROCERY MART #123'), 'Groceries');
  assert.equal(S.categorize('Something new'), 'Uncategorized');
  assert.ok(S.SPIKE_CATEGORIES.includes('Uncategorized'));
});
