# Ponton Finance — build plan (Google Sheets + Apps Script)

This plan replaces the PWA architecture in `docs/SPEC.md` (see ADR-0008). The spec is kept verbatim
as the statement of *what* Ponton does. This file says *how*, and maps each spec section to what
is kept, changed or dropped.

## 1. What you get

```
Google Drive
└── Ponton/
    ├── Ponton              ← the workbook (Google Sheet + bound Apps Script)
    ├── Inbox/              ← drop statements here (Finder via Drive for desktop, Drive app, browser)
    ├── Archive/YYYY/<institution>/   ← originals after approval, renamed consistently
    └── Backups/            ← workbook copies made before every migration + periodic CSV exports
```

Day to day:
1. Download a statement (OFX/QFX/CSV, or a Monarch export) and drop it in `Ponton/Inbox/`.
2. Within about 15 minutes, with no device needing to be on, the script parses it, dedupes,
   categorizes it with your rules, reconciles it against the closing balance, and stages the rows
   on the **Review** tab. The original moves to `Archive/`.
3. Open the Google Sheets app and tick **Approve**. The rows move to **Transactions**.
4. **Home** (the dashboard tab) shows net worth, cash flow, budget left, upcoming bills, items to
   review, stale accounts, and the retirement countdown. It all recalculates by itself.

PDFs and images: the Claude Code `/inbox` command on the Mac turns them into `*.ponton.json` in
`Inbox/`, and the script imports those like any other file (spec §4.3, unchanged in spirit).

## 2. Workbook layout (the "vault format", spec §3)

The tab order is the navigation; the Sheets app shows tabs as a strip at the bottom.

| Tab | Purpose | Edited by |
|---|---|---|
| **Home** | Dashboard: headline numbers, sparklines, charts, warnings | formulas only |
| **Review** | Staged rows: Approve ☐, account, proposed category (dropdown), flags (possible duplicate, reconciliation difference), source file | you + script |
| **Transactions** | The ledger. Columns follow spec §3: id, date, account_id, amount, payee, payee_raw, category_id, memo, tags, status, transfer_id, split_parent_id, source_file, fingerprint, created_at, modified_at, modified_by | you + script |
| **Budget** | Monthly category budgets, rollover, budget vs. actual | you |
| **Cash Flow** | Income vs. expense by month and category, savings rate | formulas |
| **Net Worth** | Assets − liabilities over time, from Balances | formulas |
| **Accounts** | Accounts: type, institution, last 4 digits, account hints, stale threshold | you |
| **Balances** | Balance snapshots: account_id, date, balance, source | script + you |
| **Categories**, **Rules**, **CSV Profiles** | Configuration (spec's YAML files become tabs) | you + script |
| **Properties**, **Valuations** | Properties with ownership and liability %, valuation history, Zillow link, rental P&L | you + script |
| **Retirement**, **Debt Payoff**, **What-If**, **Family Sheet** | Planning (Phases 5–6) | you + formulas + script |
| **Settings** | Timezone, first day of month, privacy mode, trigger interval | you |
| **Import Log** | Every import: file, hash, counts, result, duration (spec's imports.log.jsonl) | script |
| **Tables** | Reference data (military pay, VA, tax), each with effectiveDate, source and retrievedAt | script (from `data/`) |
| `_meta` (hidden) | schemaVersion, vaultId, createdWithAppVersion, createdAt | script |

Hand edits are allowed everywhere marked "you". The script validates what it reads, using the
same Zod schemas as the code, and reports problems on Home and in Import Log instead of failing.

## 3. Code architecture

```
src/
  core/        pure TypeScript, no Google APIs: money, dates, ofx, csv, monarch, ponton-json,
               dedupe, rules, reconcile, transfers, recurring, budget, retirement, debt
  gas/         thin adapters over SpreadsheetApp / DriveApp / PropertiesService / LockService
  entry.ts     global functions Apps Script calls: setup, processInbox, onEdit handlers, onOpen
data/          dated reference tables (military pay, VA, SBP, TRICARE, state tax), each with a source
fixtures/      synthetic statements and golden workbooks for tests
dist/          esbuild output (Code.js + appsscript.json) pushed with clasp; not committed
```

- **Build:** esbuild bundles `src/` into one IIFE that exposes the trigger functions as globals.
  Zod and the parsers ship inside the bundle; Apps Script runs modern JavaScript on V8.
- **Tests:** Vitest for everything in `core/`, with property tests (fast-check) for money and
  dedupe. Adapters are tested against an in-memory fake of the workbook. Golden-workbook migration
  tests cover every released schema version.
- **Deploy:** `clasp push` from a Mac (it needs your Google login, so it can't run from CI without
  storing a credential, which we won't do). A `npm run deploy` script wraps build and push.
- **CI (GitHub Actions):** lint, typecheck, tests, build, gitleaks. No deploy step.

## 4. Rules that change for Sheets

- **Money.** In code, money is integer cents as before. In cells it is a number with 2 decimals
  (cents / 100) in a currency format, so charts and formulas work. Formulas that compare money
  (reconciliation, budget left) wrap results in `ROUND(…, 2)`. Reconciliation itself runs in the
  script, in cents.
- **Dates.** At setup the spreadsheet's timezone is set to the script's. Dates are written as
  date cells built from Y/M/D in that zone and read back as `YYYY-MM-DD` with
  `Utilities.formatDate` in that zone, never through UTC.
- **Concurrency** (replaces spec §2.4). Sheets syncs in real time, so the script only has to
  avoid fighting you: every script run takes `LockService`, writes in batches, and addresses rows
  by stable `id`, never by row number.
- **Never destroy data.** Rejected Review rows go to a hidden **Rejected** tab instead of being
  deleted. Inbox files are moved, never deleted. Every migration first copies the whole workbook
  to `Backups/`.
- **Secrets.** API keys (RentCast) live in the script's *user properties*, which only the
  person who set them can read: never in a cell and never in the repo.

## 5. Spec mapping

| Spec | Status |
|---|---|
| §1 Product summary | **Kept.** "Static web app on GitHub Pages" becomes "a Google Sheet + script in your Drive." |
| §2.1 App stack | **Changed** (ADR-0008): TypeScript + esbuild + clasp + Vitest. No React, Vite, Dexie or PWA. |
| §2.2 Storage providers | **Dropped.** Sheets and Drive are the storage; tests use in-memory fakes. |
| §2.3 Google auth | **Dropped.** Users authorize the script once; Google manages the tokens. No OAuth client to create. |
| §2.4 Sync | **Replaced** by Sheets real-time sync + LockService (§4 above). |
| §3 Vault format | **Changed** to the workbook layout (§2 above). Still a public contract with schemaVersion and migrations. |
| §4 Ingestion | **Kept**: OFX/QFX, CSV with saved profiles (the mapping "wizard" is a CSV Profiles row the script pre-fills from the unknown file's headers), Monarch, `*.ponton.json`; dedupe per ADR-0006; reconciliation; review; archive; rules; transfers; recurring; stale accounts. |
| §4.3 `/inbox` command | **Kept** for PDFs and images. RentCast refresh **moves into the script** (monthly trigger, 50/month cap, key in user properties). |
| §5 Features | **Kept** as tabs. Mobile gestures (swipe, sheets) become checkboxes and dropdowns. Privacy mode = a Settings switch that changes amount formats to `"•••"`. |
| §6 Military retirement | **Kept** in full, plus CRSC (ADR-0007). The calculations run in the script, are tested in `core/`, and write projection tables; inputs and formulas are visible. |
| §7 Apple HIG design system | **Dropped.** Replaced by a workbook style guide: one accent color, banded tables, frozen headers, consistent number formats, conditional formatting that never relies on color alone, and charts kept minimal. |
| §8 Security and privacy | **Kept**, minus CSP. Repo guardrails (gitignore, pre-commit, gitleaks) unchanged. |
| §9 Release engineering | **Kept**: semver, schema migrations with backups, golden tests, CHANGELOG. "Service worker update" becomes "script version check + What's New note on Home." Distribution for other people (template copy + versioned library) is decided in Phase 7. |

## 6. Phases

Each phase ends with a stop-and-report: what was built, how to test it on your iPhone, known
gaps, and the plan for the next phase.

**Phase 0: feasibility spike** (`spike/sheets/`, paste-in, no tooling). It proves:
- a time-driven trigger picks up a file dropped into `Inbox/` from the Drive app;
- CSV parsing, dedupe across overlapping files, and archiving;
- that **ticking checkboxes in the iPhone Sheets app** fires the approve handler (installable
  `onEdit`), with the timer as a fallback;
- that a chart on Home renders and updates in the Sheets app;
- whether the custom menu appears on iPhone, iPad and Mac;
- (optional) that edits by your spouse, from a shared folder, run the script.

**Phase 1: foundations.** Repo tooling (TypeScript, esbuild, Vitest, clasp, lint, lefthook,
gitleaks, CI). `setup()` builds the workbook and folders from nothing. Schema in `_meta`, the
migration runner with backup and its first golden test, a Settings tab, the Import Log, privacy
mode, the workbook style guide, and the default categories.
*Acceptance:* a fresh setup on a new Google account works with no manual steps beyond
authorization; a migration test passes; the iPhone layout is readable.

**Phase 2: ledger and import.** Accounts, Categories, Rules; the OFX/QFX, CSV-profile and Monarch
importers; dedupe (ADR-0006), reconciliation, Review, Archive, Import Log; split and transfer
linking; the "always categorize X as Y" rule (a Review checkbox creates the rule).
*Acceptance:* the synthetic OFX, CSV and Monarch fixtures import correctly; re-importing a file
creates zero duplicates; a reconciliation mismatch is held for review.

**Phase 3: budget, cash flow, Home, Net Worth.** Budgets with rollover, the cash flow tab,
recurring bills, the full Home dashboard, net worth history, stale-account warnings.

**Phase 4: properties and `/inbox`.** Properties with ownership and liability %, valuations, the
Zillow link, rental P&L; the Claude Code `/inbox` command for PDFs and images; RentCast refresh
with its cap.

**Phase 5: military retirement.** The full spec §6 module plus CRSC, with official, cited tables
and hand-checked worked examples in the tests.

**Phase 6: planning.** Debt payoff, What-If, the Family Sheet with PDF export (Sheets export of
that tab to `Ponton/`).

**Phase 7: public release.** Template workbook, the update path for other people (versioned
library), a sample synthetic workbook, complete docs, CHANGELOG, v1.0.0.

## 7. Open risks (Phase 0 answers the first three)
1. Editing on a phone: how usable approving and recategorizing is in the Sheets app.
2. Whether installable `onEdit` triggers fire for edits made in the mobile app (expected yes;
   the time trigger is the fallback either way).
3. Custom menus on mobile (expected: not shown; nothing important depends on them).
4. Sheets performance past roughly 50k transactions (QUERY formulas). Mitigation: summary tables
   computed by the script.
5. Updates for other people's copies (Phase 7).
