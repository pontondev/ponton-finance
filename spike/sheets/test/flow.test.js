// End-to-end flow of Code.js against the in-memory fake: setup → drop → import → approve → dedupe.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createFakeGas } = require('./fake-gas.js');

const code = fs.readFileSync(path.join(__dirname, '..', 'Code.js'), 'utf8');

function boot() {
  const fake = createFakeGas();
  const ctx = vm.createContext({ ...fake.globals, console });
  vm.runInContext(code, ctx);
  return { ...fake, run: (fn, ...args) => ctx[fn](...args) };
}
const folder = (f, root, ...names) => names.reduce((dir, n) => dir.getFoldersByName(n).next(), root);
const dataRows = (sheet, first) => sheet.cells.slice(first - 1).filter((r) => r.some((v) => v !== '' && v !== undefined));
const logEvents = (ss) => dataRows(ss.getSheetByName('Log'), 2).map((r) => `${r[1]}: ${r[2]}`);

test('setup builds folders, tabs, samples and triggers, and is idempotent', () => {
  const g = boot();
  g.run('setup');
  g.run('setup');
  const ponton = folder(g, g.root, 'Ponton');
  assert.equal(g.ssFile.parent, ponton, 'spreadsheet moved into Ponton/');
  for (const n of ['Inbox', 'Archive', 'Samples']) assert.ok(ponton.getFoldersByName(n).hasNext(), n);
  assert.equal(ponton.getFoldersByName('Inbox').next().children().length, 0);
  assert.deepEqual(folder(g, g.root, 'Ponton', 'Samples').children().map((f) => f.name).sort(), ['sample-checking-1.csv', 'sample-checking-2.csv']);
  assert.deepEqual(g.ss.getSheets().map((s) => s.name), ['Home', 'Review', 'Transactions', 'Log'], 'Sheet1 reused as Home, nothing deleted');
  assert.deepEqual(g.triggers.map((t) => `${t.fn}:${t.kind}`).sort(), ['handleEdit:edit', 'processInboxTimer:time']);
  assert.equal(g.ss.getSheetByName('Home').charts.length, 1);
  assert.equal(g.ss.tz, 'Pacific/Honolulu');
});

test('drop → timer import → checkbox approve → overlapping file dedupes', () => {
  const g = boot();
  g.run('setup');
  const inbox = folder(g, g.root, 'Ponton', 'Inbox');
  const archive = folder(g, g.root, 'Ponton', 'Archive');
  const samples = folder(g, g.root, 'Ponton', 'Samples');
  const review = g.ss.getSheetByName('Review');
  const tx = g.ss.getSheetByName('Transactions');

  // "Move" sample 1 into Inbox, as the owner would in the Drive app.
  samples.getFilesByName('sample-checking-1.csv').next().moveTo(inbox);
  g.run('processInboxTimer');
  assert.equal(dataRows(review, 3).length, 10);
  assert.equal(inbox.children().length, 0, 'inbox emptied');
  assert.deepEqual(archive.children().map((f) => f.name), ['2026-11_sample-checking-1.csv']);
  const first = dataRows(review, 3)[0];
  assert.equal(first[0], false, 'approve checkbox unticked');
  assert.equal(first[2], 'PAYROLL DEPOSIT ACME CORP');
  assert.equal(first[3], 2500);
  assert.equal(first[4], 'Income');
  assert.ok(first[1] instanceof Date || Object.prototype.toString.call(first[1]) === '[object Date]');

  // Tick rows 1–3 and the control checkbox (installable onEdit path).
  for (const r of [3, 4, 5]) review.set(r, 1, true);
  review.set(1, 1, true);
  g.run('handleEdit', { range: review.getRange('A1'), value: 'TRUE' });
  assert.equal(dataRows(tx, 2).length, 3);
  assert.equal(dataRows(review, 3).length, 7);
  assert.equal(review.get(1, 1), false, 'control reset');
  const t0 = dataRows(tx, 2)[0];
  assert.equal(t0[1], '2026-11', 'month column');
  assert.equal(t0[9], 'owner@example.com', 'approved by');

  // Sample 2 overlaps (Nov 15/18/20): some of those rows are in Review, some approved; none may repeat.
  samples.getFilesByName('sample-checking-2.csv').next().moveTo(inbox);
  g.run('processInboxTimer');
  assert.equal(dataRows(review, 3).length, 7 + 4, 'only the 4 new rows staged');
  assert.ok(logEvents(g.ss).some((e) => /7 rows, 4 new to Review, 3 duplicates skipped/.test(e)));

  // Re-dropping an archived file adds nothing.
  archive.getFiles().next().moveTo(inbox);
  g.run('processInboxTimer');
  assert.equal(dataRows(review, 3).length, 11);
});

test('timer approves ticked rows if the edit trigger never fired (mobile fallback)', () => {
  const g = boot();
  g.run('setup');
  const inbox = folder(g, g.root, 'Ponton', 'Inbox');
  folder(g, g.root, 'Ponton', 'Samples').getFilesByName('sample-checking-1.csv').next().moveTo(inbox);
  g.run('processInboxTimer');
  const review = g.ss.getSheetByName('Review');
  review.set(3, 1, true);
  review.set(1, 1, true); // ticked, but no handleEdit call
  g.run('processInboxTimer');
  assert.equal(dataRows(g.ss.getSheetByName('Transactions'), 2).length, 1);
  assert.ok(logEvents(g.ss).some((e) => /^approved: 1 row/.test(e)));
});

test('Home "Process Inbox now" checkbox runs the import and resets', () => {
  const g = boot();
  g.run('setup');
  const home = g.ss.getSheetByName('Home');
  home.set(3, 2, true);
  g.run('handleEdit', { range: home.getRange('B3'), value: 'TRUE' });
  assert.equal(home.get(3, 2), false);
  assert.match(String(home.get(4, 2)), /\(checkbox\)$/);
});

test('non-CSV and unreadable files are left in Inbox and logged once', () => {
  const g = boot();
  g.run('setup');
  const inbox = folder(g, g.root, 'Ponton', 'Inbox');
  inbox.createFile('statement.pdf', '%PDF', 'application/pdf');
  inbox.createFile('weird.csv', 'foo,bar\n1,2\n');
  g.run('processInboxTimer');
  g.run('processInboxTimer');
  assert.equal(inbox.children().length, 2);
  const events = logEvents(g.ss);
  assert.equal(events.filter((e) => /statement\.pdf/.test(e)).length, 1);
  assert.equal(events.filter((e) => /weird\.csv.*no header row/.test(e)).length, 1);
});

test('onOpen adds the menu and logs that it fired', () => {
  const g = boot();
  g.run('setup');
  g.run('onOpen');
  assert.ok(logEvents(g.ss).some((e) => /^onOpen: menu added/.test(e)));
});
