# Ponton Finance — working rules

Free, open-source personal finance in **Google Sheets + Apps Script** (ADR-0008). The workbook and an
`Inbox/` folder live in the user's own Google Drive. A timer processes dropped statements and the
user approves rows in the Sheets app. No server, no paid services.

- What the product does: `docs/SPEC.md` (the original spec, verbatim, never edited).
- How it's built now: `docs/PLAN.md` (architecture, workbook layout, spec mapping, phases).
- Decisions: `docs/adr/` (index in `docs/adr/README.md`). ADR-0008 supersedes the PWA ADRs.

## Process
- Build one phase at a time (`docs/PLAN.md` §6). At the end of each phase, stop and report: what was
  built, how to test it on iPhone, known gaps, and the plan for the next phase. Don't start the
  next phase until the owner says "Proceed to Phase N."
- Plan before code for anything non-trivial. Record lasting decisions as ADRs; never rewrite an
  accepted ADR (supersede it).
- Verify, don't recall: rates, tables, API behavior and licenses come from the current official
  source, with the URL and retrieval date next to the data. If something can't be verified, say so
  and label it an estimate in the workbook.
- Write tests alongside code. Importers, migrations, reconciliation and retirement math need
  thorough unit tests with synthetic fixtures; retirement tests include hand-checked examples.
- Commit at each meaningful milestone with a clear message. Push only to the session's working branch.

## Conventions
- TypeScript strict in `src/`. `src/core/` is pure (no Google services) and holds all real logic;
  `src/gas/` holds thin adapters. Bundled by esbuild into one Apps Script file; deployed with clasp.
- **Money:** integer cents in code. Cells hold cents/100 in a currency format. Formulas that
  compare money use `ROUND(…, 2)`. Reconciliation and any other money math run in the script, in cents.
- **Dates:** `YYYY-MM-DD` strings in code. The spreadsheet timezone equals the script timezone
  (set at setup). Write dates as `new Date(y, m-1, d)`; read with `Utilities.formatDate` in that
  zone. Never round-trip through UTC.
- **Text columns** (ids, fingerprints, months) get the `@` number format *before* writing, so
  Sheets doesn't turn them into numbers or dates.
- Every script run takes `LockService`, writes in batches, and addresses rows by stable id, never by
  row number held across runs.
- Validate everything read from the workbook (Zod). A bad hand edit produces a friendly note on
  Home and in Import Log, never a crash.
- Data tables (military pay, VA, tax, ...) live in `data/` as dated JSON with `effectiveDate`,
  `source` and `retrievedAt`.

## Never do
- Never commit personal data: statements, real account numbers, names, addresses, emails, tokens,
  keys. Fixtures are synthetic. No `*.pdf`, `*.ofx`, `*.qfx`, `*.qbo` anywhere; no `*.csv` outside
  `fixtures/`.
- Never destroy user data. Inbox files are moved, never deleted. Rejected rows go to a hidden
  Rejected tab. Every schema migration first copies the whole workbook to `Backups/`.
- Never delete or overwrite a user's tab or row to make room for defaults. User data wins.
- Never edit a released migration. Add a new one.
- Never put API keys in a cell, the repo or a log. They go in the script's user properties.
- No analytics and no calls to third-party services except ones the user configures (RentCast).

## Commands
- Phase 0 spike tests: `cd spike/sheets && node --test 'test/*.test.js'`. These cover the pure
  functions, plus an end-to-end flow against an in-memory fake of Apps Script (`test/fake-gas.js`).
- The spike is deployed by pasting `spike/sheets/Code.js` into the Apps Script editor
  (`docs/phase0/TEST-PLAN.md`).
