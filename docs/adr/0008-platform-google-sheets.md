# ADR-0008: Platform — Google Sheets + Apps Script instead of a PWA

- **Status:** Accepted (owner's decision, 2026-12-18)
- **Date:** 2026-12-18
- **Supersedes:** ADR-0001 (tech stack), ADR-0003 (auth method), ADR-0004 (icons), ADR-0005 (CSP)
- **Amends:** SPEC §1, §2, §5 (UI), §7, §8, §9. See `docs/PLAN.md` for the section-by-section mapping.

## Context
The owner's priorities: free, nothing to host, works on iPhone/iPad/Mac, an Inbox that updates
things by itself, and "as easy as opening Monarch." The PWA plan had two structural problems:

1. **Sign-in.** A backend-less browser app gets no Google refresh token, and renewal needs a user
   gesture. On iOS, which discards Home Screen apps from memory often, that means a sign-in tap on
   most launches.
2. **No background processing.** iOS doesn't run web apps in the background, so the Inbox would
   only be processed while the app is open.

Excel was considered and rejected. Editing on Mac and on iPads larger than 10.1" needs a paid
Microsoft 365 subscription, and automatic folder processing would need Power Automate, whose
support for personal accounts is unclear.

## Decision
Ponton is a **Google Sheets workbook** with a **bound Apps Script** project, living in a `Ponton/`
folder in the owner's Google Drive.

- Statements dropped into `Ponton/Inbox/` are processed by a **time-driven trigger** that runs on
  Google's servers, whether or not any device is open.
- The user reviews and approves in the workbook (checkboxes and dropdowns), on any device, in the
  Google Sheets app or in a browser.
- Dashboards are formulas and Sheets charts, recalculated by Sheets.
- Code is written in TypeScript in this repo, tested with Vitest, bundled by esbuild into one
  Apps Script file, and deployed with `clasp`.

## Consequences
**Gained**
- No sign-in friction. The Sheets app stays signed in, and the script is authorized once.
- The Inbox is processed in the background (90 min/day of trigger time and 6 min per run on
  consumer accounts; a household uses a small fraction of that).
- Nothing to host. GitHub only stores the code.
- The data is readable and editable without Ponton: it's a spreadsheet.
- Formulas are visible, which serves the spec's "show the formula" requirement.

**Lost or weakened**
- The first-party Apple look of SPEC §7: swipe actions, sheets with detents, spring motion,
  scrubbable charts.
- Editing on a phone is clunkier than in a native app.
- Custom menus and sidebars probably don't appear in the Sheets mobile app (unverified; tested in
  Phase 0). Mobile actions therefore use checkboxes and dropdowns.
- Formula cells hold floating-point numbers. Money math in the **script** stays in integer cents;
  formulas that compare money wrap the result in `ROUND(…, 2)` (see `docs/PLAN.md`).
- Distribution to other people becomes "make a copy of the template," with updates through a
  versioned Apps Script library or by re-pushing. Decided in Phase 7.

**Unchanged**
- Data stays in the user's own Google Drive (ADR-0002).
- The rules still hold: money as cents in code, never delete user data, back up before every
  migration, no personal data in the repo, cite every rate and table.
- ADR-0006 (dedupe) and ADR-0007 (CRSC) still apply.

## Sources
- Apps Script quotas (consumer: 90 min/day total trigger runtime, 6 min per execution):
  https://developers.google.com/apps-script/guides/services/quotas (via search, 2026-12-18)
- Excel for iPhone/iPad free editing only on screens ≤10.1": https://apps.apple.com/gb/app/microsoft-excel/id586683407
  (via search, 2026-12-18)
- Excel for Mac requires a Microsoft 365 subscription to edit: https://apps.apple.com/app/microsoft-excel/id462058435
  (via search, 2026-12-18)
