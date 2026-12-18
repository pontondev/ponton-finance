# Ponton Finance — working rules

Free, open-source, local-first personal finance PWA. Data lives in the user's own Google Drive
"vault" (plain text). No server, no paid services. Full spec: `docs/SPEC.md` (verbatim, never
edited). Amendments and decisions: `docs/adr/` (the index is in `docs/adr/README.md`).

## Process
- Build one phase at a time (phases are in KICKOFF Part 3, summarized below). At the end of each
  phase, stop and report: what was built, how to test it on iPhone, known gaps, and the plan for the
  next phase. Don't start the next phase until the owner says "Proceed to Phase N."
- Plan before code for anything non-trivial. Record lasting decisions as ADRs.
- Verify, don't recall: rates, tables, API behavior and licenses come from the current official
  source, with the source URL and retrieval date next to the data. If something can't be verified,
  say so and label it an estimate in the UI.
- Write tests alongside code. Importers, migrations, reconciliation and retirement math need
  thorough unit tests with synthetic fixtures; the retirement tests include hand-checked examples.
- Commit at each meaningful milestone with a clear message. Push only to the session's working branch.

## Conventions
- TypeScript strict. React + Vite (see ADR-0001). Pure domain logic (`src/domain`, `src/retirement`)
  never touches I/O, the DOM or storage.
- Money is integer cents (`Cents`) in memory and a signed decimal string in files. Never do
  currency math in floating point; parse and format through the money module only.
- Dates without times are `YYYY-MM-DD` strings (`PlainDate`). Never turn them into `Date` or UTC
  timestamps. Timestamps (created_at, etc.) are ISO 8601 with an offset.
- All storage access goes through `StorageProvider`. No Drive calls outside the provider.
- Every vault file is validated with Zod on read; bad hand edits produce a friendly error, never a crash.
- YAML is written with the `yaml` Document API so user comments and key order survive.
- Data tables (military pay, VA, tax, ...) live in `data/` as dated JSON with
  `effectiveDate`, `source`, `retrievedAt`. Updating them is a data-only change.

## Never do
- Never commit personal data: statements, real account numbers, names, addresses, emails, tokens,
  client IDs or secrets. Fixtures are synthetic. No `*.pdf`, `*.ofx`, `*.qfx`, `*.qbo` anywhere; no
  `*.csv` outside `fixtures/`.
- Never destroy user data. Nothing in the vault is deleted: files move to `Archive/` or `.trash/`.
  Every schema migration writes a zip backup to `Backups/` first.
- Never edit a released migration (`src/migrations/NNNN-*.ts`). Add a new one.
- Never overwrite a user's vault file with shipped defaults. User files always win.
- Never write OAuth tokens or API keys to the vault, the repo, logs or analytics. There are no
  analytics and no third-party scripts besides Google auth/Drive.
- Never auto-reload the app while there are unsaved edits.

## Phases
0. Feasibility spike (Google auth inside an iOS Home Screen app, Drive read/write, changes API) —
   `spike/phase0/`, deployed by `.github/workflows/deploy-spike.yml`.
1. Foundations: scaffolding, guardrails, design system, shell, storage providers, vault, migrations,
   cache, sync, settings, privacy mode.
2. Ledger and import. 3. Budget, cash flow, Home, Net Worth. 4. Properties and `/inbox`.
5. Military Retirement. 6. Planning. 7. Public release.

## Commands
- Phase 0 spike tests: `node --test 'spike/phase0/test/*.test.js'`
- Serve the spike locally: `npx serve spike/phase0` (Google sign-in needs an origin registered on the
  OAuth client, so real auth testing happens on the deployed Pages URL).
