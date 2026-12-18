<!--
Part 2 of KICKOFF.md, saved verbatim on 2026-12-18. Only the formatting was converted to Markdown
(headings, list markers, code block). Changes to the spec are recorded as ADRs in docs/adr/,
not as edits to this file. See docs/adr/README.md for the index of amendments.
-->

# Part 2: Specification

## 1. Product summary

Ponton Finance replaces paid aggregators like Monarch. It has:

- No bank sync. You download statements; the app reads them.
- No server and no paid services. It's a static web app (PWA) on GitHub Pages.
- Your data in your own Google Drive. It's a plain-text "vault" folder you can read and edit without the app.
- An Inbox workflow. Drop statements into Inbox/; the app parses, deduplicates, reconciles, and asks you to approve.
- A native Apple feel on iPhone, iPad, and Mac (Home Screen / Dock web app).
- Built to be published. Other people can fork or use it with their own Google account and vault, and app updates must never break their vaults.

Non-goals for v1: bank aggregation (Plaid, SimpleFIN, etc.), any backend server, telemetry or analytics, investment holdings at the lot level (balances only for v1), multi-currency.

## 2. Architecture

### 2.1 App

- A static SPA and installable PWA, deployed to GitHub Pages.
- Stack: TypeScript (strict), Vite, and a modern component framework. Propose React or Svelte and justify the choice based on fluid Apple-style motion and gesture quality.
- Schema validation: Zod or equivalent. Every vault file is validated on read.
- Local cache: IndexedDB (Dexie or equivalent). It mirrors the vault for instant load and offline reading, and can always be rebuilt from Drive.
- Charts: custom SVG on d3-scale/d3-shape (or similar), styled like Apple Stocks/Health. No heavy chart-library look.

### 2.2 Storage abstraction

Define a StorageProvider interface (list, read, write, move, metadata, changes since token). Implement three providers:

- GoogleDriveProvider: production for v1.
- LocalFolderProvider: File System Access API in desktop Chrome, for development and for users who want local-only storage.
- MemoryProvider: for tests.

All app logic goes through the interface. No Drive calls outside the provider.

### 2.3 Google auth (needs the Phase 0 spike)

- Each user brings their own Google Cloud OAuth client ID (Web application type), kept in "Testing" status with their household added as test users. A first-run setup screen asks for the client ID and stores it locally. docs/SETUP-GOOGLE.md gives screenshot-level steps.
- Scope: full drive. The narrower drive.file can't see files the user drops into Inbox/ through Drive itself, which breaks the core workflow. Explain this trade-off plainly in the setup doc.
- There is no backend, so a token-based browser flow is required. Phase 0 must test the candidate methods (Google Identity Services token client with popup vs. full-page redirect OAuth) inside an iOS Home Screen web app, where popups are known to be unreliable. Pick the most robust method and document it in an ADR.
- Keep tokens in memory or sessionStorage only. Never write them to the vault or log them.
- Household sharing: a second person (spouse) uses the same vault because the owner shares the Ponton folder with their Google account. The app must handle a vault located in "Shared with me" and record modifiedBy on edits.

### 2.4 Sync and concurrency

- On launch and whenever the app returns to the foreground, pull deltas from the Drive changes API (start page token stored locally) and refresh the cache.
- Optimistic concurrency: before writing a file, compare its current Drive revision or modified time to the one you read. If it changed, re-read and merge rows by stable id. Show a conflict sheet only when the same row was edited on both sides.
- Debounce writes. Queue edits while offline and flush them when back online. Show sync state subtly: last synced time and a pending-changes indicator.

## 3. Vault format (public contract; document in docs/VAULT-FORMAT.md)

```
Ponton/
  vault.json                 # { schemaVersion, vaultId, createdWithAppVersion, createdAt }
  settings.yaml              # currency, first day of month, privacy mode default, etc.
  accounts.yaml
  categories.yaml
  rules.yaml
  budget.yaml
  properties.yaml
  retirement.yaml
  importers/csv-profiles.yaml   # saved CSV column mappings per institution
  Ledger/YYYY/YYYY-MM.csv       # transactions, one file per month
  Balances/balances.csv         # balance snapshots: account_id,date,balance,source
  Properties/valuations.csv     # property_id,date,value,source(manual|zillow-manual|rentcast)
  Inbox/                        # user drop zone
  Inbox/_staged/                # parsed, awaiting review (app-managed)
  Archive/YYYY/<institution>/   # originals after approval, renamed consistently
  Backups/                      # zip snapshots made before migrations
  .trash/
  imports.log.jsonl             # every import: file, hash, counts, result
```

- Ledger CSV columns (stable, versioned): id, date, account_id, amount, payee, payee_raw, category_id, memo, tags, status(pending|cleared|reconciled), transfer_id, split_parent_id, source_file, fingerprint, created_at, modified_at, modified_by. Amounts are signed decimal strings in the file and integer cents in memory.
- Human-readable YAML for configuration. The files must survive hand edits; validate them and show friendly errors instead of crashing.

## 4. Ingestion pipeline

### 4.1 Importer plugins

Interface: detect(file) → confidence, parse(file) → NormalizedStatement.

NormalizedStatement contains: institution, account hint (last 4 / OFX ACCTID), period start and end, opening and closing balances where available, and transactions.

Define it as a JSON Schema in schemas/normalized-statement.schema.json.

Built-in importers for v1:

1. OFX/QFX, both the SGML (1.x) and XML (2.x) variants.
2. Generic CSV with a mapping wizard. The first time a CSV format appears, the user maps columns (date, amount or debit/credit, payee, etc.) in a sheet. The app saves the profile and auto-detects that format afterward.
3. Monarch CSV export for migration: both transactions and account balances. The user exports from Monarch's web app under Settings → Data. Map Monarch categories to Ponton categories, and offer to recreate Monarch categories as-is.
4. Ponton normalized JSON (*.ponton.json), the output of the Claude Code /inbox command for PDFs and images.

Each importer lives in its own file under src/importers/, documented in docs/IMPORTERS.md so contributors can add banks without touching core code.

### 4.2 Processing

- Dedupe: use OFX FITID when present. Otherwise use a fingerprint of the hash of (account, date, amount, normalized payee, occurrence index that day). Overlapping downloads must be harmless.
- Account matching: map statement account hints to accounts.yaml. For an unknown account, prompt to match it or create one.
- Reconciliation: when a statement has a closing balance, check it against the ledger. On a mismatch, hold the import in review and show the difference. Write a balance snapshot to Balances/ on success.
- Review sheet: show staged transactions with proposed categories. The user can approve all, edit, or reject. On approval, write to the ledger, move the original to Archive/YYYY/<institution>/YYYY-MM_<Institution>-<AccountName>-<last4>_<type>.<ext>, and append to imports.log.jsonl.
- Categorization:
  - Apply the rules engine (rules.yaml: payee contains/regex, amount range, account → category, payee rename, tags), in order.
  - When the user recategorizes a transaction, offer "Always categorize <payee> as <category>?", which creates a rule, with an option to apply it to past transactions.
  - Ship a sensible default category set.
- Transfers: detect opposite amounts between the user's own accounts within ±5 days, link them with transfer_id, and exclude them from spending and income.
- Recurring: detect payee and amount cadence to build an upcoming-bills list.
- Stale-account warning: flag accounts with no new data in more than 35 days.

### 4.3 Claude Code /inbox command

Ship .claude/commands/inbox.md in the repo. When run on a Mac with Google Drive for desktop, it should:

1. Read the local vault path from ~/.config/ponton/config.json (not in the repo).
2. Turn each PDF or image in Inbox/ into a *.ponton.json file that validates against the schema, including period and closing balance. Leave the original in place; the app archives it after approval.
3. Never write to the ledger directly. The app's review flow is the only write path.
4. Optionally refresh property valuations through the RentCast API. Keep the key in the local config, never in the vault or repo. Hard-cap usage at 50 requests per month (the free plan's limit, verified at build time) and track the count locally. Append to Properties/valuations.csv with source rentcast.

## 5. Features (v1)

Navigation: a bottom tab bar on iPhone and a sidebar split view on iPad and Mac (widths ≥ 768px).
Tabs: Home · Transactions · Budget · Net Worth · Plan. Settings opens from Home.

- Home:
  - net worth headline with sparkline
  - this month's cash flow
  - budget remaining
  - upcoming bills
  - Inbox badge ("3 statements to review")
  - stale-account warnings
  - countdown to the military retirement date, if configured
- Transactions: search, filters, edit, split, bulk recategorize, swipe actions, rule creation, and transfer linking.
- Budget: monthly category budgets with optional rollover, budget vs. actual, and a cash flow view (income vs. expense by month and category, savings rate).
- Net Worth: assets minus liabilities with a history chart from balance snapshots.
  - Account types: checking, savings, credit card, loan, mortgage, brokerage, retirement (TSP/IRA/401k), HSA, 529/UTMA, vehicle, property, other.
  - Accounts can be updated manually or from statements.
- Properties (within Net Worth):
  - Fields: address, purchase price and date, ownership % (decimal, e.g. 33.33), linked loans each with their own liability % (default: the ownership %), and valuation history.
  - Valuation sources: manual (labeled "Zestimate" when the user enters one from Zillow, with a one-tap link that opens the property's Zillow page) and RentCast (from /inbox).
  - Net worth counts only the user's share. The detail page shows both the full value and the user's share.
  - Rental P&L at the user's share: rent, expenses (from the ledger by property tag), NOI, cash flow, cap rate, cash-on-cash.
- Plan:
  - Military Retirement (section 6).
  - Debt Payoff: avalanche, snowball, and custom extra-payment scenarios; interest saved; payoff dates.
  - What-If: "Can I afford" one-time and monthly purchases; keep vs. sell a property (net proceeds after costs vs. ongoing cash flow and appreciation assumptions).
  - Family Sheet (Phase 6): an asset schedule for a spouse or executor showing accounts, where they're held, beneficiaries, and contacts, with export to PDF. No credentials are ever stored.
- Settings: vault location, Google account, household, categories, rules, CSV profiles, privacy mode (blur all amounts; toggle with a tap on the Home title), appearance (follow system by default), export (zip of the vault), app version and "What's New."

## 6. Military Retirement module

This must be generic (any user) and transparent. Every output shows its formula and inputs on tap.

Inputs:

- retirement system: Final Pay, High-3, CSB/REDUX, BRS
- component (Active Duty for v1; Reserve/Guard as a later phase)
- Pay Entry Base Date (PEBD)
- current grade and date of rank
- planned promotions (grade + date)
- planned retirement date
- VA rating (current and expected) with dependent status
- SBP election and base amount
- post-retirement state of residence
- federal filing status
- TSP balance, contribution %, return assumption
- annual pay-raise assumption for future years
- COLA assumption

Calculations:

- Month-by-month basic pay projection from official pay tables by grade × years-of-service bracket (from PEBD), with raises on Jan 1.
- High-3 = the average of the highest 36 months of basic pay.
- System multipliers per DFAS rules, including CSB/REDUX's reduction and later catch-up, and BRS's 2.0%. Verify every formula against current DFAS sources and cite them.
- VA compensation and offset: concurrent receipt (CRDP) eligibility rules vs. the VA waiver of retired pay. Show the taxable vs. tax-free split.
- SBP premium and benefit, TRICARE retiree enrollment fees, VGLI option: use current official rates.
- Federal tax estimate and a state tax table for military retired pay treatment by state (data file, with source per state).
- COLA projections: CPI-based, with REDUX's CPI−1% where it applies.
- Scenario comparison: up to 3 scenarios side by side (e.g., retire at 20 vs. 22, VA 50% vs. 70%).
- TSP projection to the retirement date and beyond.

Data:

- All tables live in data/military/ as dated JSON with effectiveDate, source, and retrievedAt.
- Future years are projected using the assumption inputs and labeled as projected.
- Updating tables each year is a data-only change.

UI: a large countdown, a projected monthly retirement income breakdown (gross, VA, SBP, taxes, net), and a pay-history chart. Include a disclaimer: estimates only, verify with DFAS/RSO.

## 7. Design system: "Apple Human Interface Guidelines, on the web"

The app should feel like a first-party Apple app. Read Apple's HIG (iOS and iPadOS) before building the design system.

- Type: the system font stack (-apple-system, BlinkMacSystemFont, system-ui, ...). Don't download SF Pro fonts (licensing). Use a type scale that mirrors iOS Dynamic Type defaults (Large Title through Caption 2), in rem so it respects user text-size settings. Use tabular numbers for all money.
- Color: semantic tokens that mirror iOS system colors (label hierarchy, grouped backgrounds, separators, system tints). Light and dark follow prefers-color-scheme automatically, and prefers-contrast is supported. Use one accent color. No multi-theme picker.
- Layout: inset grouped lists, large titles that collapse on scroll, sheets (iPhone sheets with medium and large detents; centered modals on Mac), swipe actions, context menus, pull to refresh, safe-area insets, and 44pt minimum touch targets.
- Motion: spring-based and interruptible; respect prefers-reduced-motion. Don't rely on haptics (Safari doesn't support the Vibration API).
- Icons: don't use SF Symbols (Apple's license limits them to Apple-platform apps). Use an MIT- or ISC-licensed set with a similar line weight; justify the choice in an ADR.
- Charts: minimal axes, soft gradient fills, and finger scrubbing with a value callout (like Stocks and Health).
- PWA polish:
  - web manifest and apple-touch-icon
  - light and dark theme-color
  - standalone display
  - no rubber-band artifacts and no double-tap zoom on controls
  - a clean app icon
- Accessibility: VoiceOver labels on everything, color is never the only signal, and the layout works at large text sizes.

## 8. Security and privacy

- No analytics and no third-party scripts except Google's auth and Drive APIs. Set a strict Content Security Policy.
- Tokens stay in memory or sessionStorage only. API keys never go into the vault or the repo.
- Privacy mode blurs amounts for use in public or for screenshots.
- Repo guardrails:
  - a .gitignore covering data and config
  - a pre-commit hook that blocks *.pdf, *.ofx, *.qfx, *.qbo anywhere, and blocks *.csv outside fixtures/
  - a secret scanner (e.g., gitleaks) in the pre-commit hook and in CI

## 9. Release engineering (updates must never break users)

- Semantic versioning. The vault format is the public contract: a breaking vault change requires a major version bump and a migration.
- Migrations:
  - src/migrations/NNNN-description.ts, ordered and never edited after release.
  - On load: if vault.schemaVersion is less than the app's, write a zip backup to Backups/, migrate, then write.
  - If vault.schemaVersion is greater than the app's (an old app opening a newer vault), open in read-only mode with an "Update Ponton" message.
  - Golden migration tests: CI keeps a fixture vault for every released schema version and proves each one migrates to the current version without data loss.
- Service worker updates: detect a new version and show an "Update available" banner. Never auto-reload while the user has unsaved edits. Show a "What's New" sheet from CHANGELOG.md after updating.
- Defaults vs. user files: the app ships default categories, rules, and tables; files in the user's vault always take priority. Updates never overwrite user files.
- CI (GitHub Actions): lint, typecheck, unit tests, migration tests, build, and deploy to GitHub Pages on version tags.
- Docs: README.md, docs/SETUP-GOOGLE.md, docs/VAULT-FORMAT.md, docs/IMPORTERS.md, CONTRIBUTING.md, and CHANGELOG.md (Keep a Changelog format). License: MIT, with a "not financial advice" disclaimer.
- Users can use the hosted GitHub Pages app with their own OAuth client ID (they add the Pages origin to their client), or fork it and deploy their own copy to control when they update.
