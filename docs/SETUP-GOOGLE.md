# Setting up Ponton in your Google account

> **Draft.** Phase 1 replaces the paste-in step with an install that pushes the built script for
> you, and adds screenshots. For Phase 0, follow [phase0/TEST-PLAN.md](phase0/TEST-PLAN.md).

Ponton is a Google Sheet with an Apps Script program attached. Both live in your own Google Drive
and run under your own Google account. There's no server, no OAuth client to create, and no billing.

## What you'll approve, and why
The first time the script runs, Google asks you to authorize it:
- **See, edit, create and delete your spreadsheets:** to write Review, Transactions and the
  dashboard.
- **See, edit, create and delete all of your Google Drive files:** to read statements you drop
  into `Ponton/Inbox/` and move them to `Archive/`. Google has no narrower permission that lets a
  script see files you add yourself through the Drive app or Finder.
- **Run when you are not present:** for the timer that processes the Inbox in the background.

Google shows "**Google hasn't verified this app**" because the script is yours and unpublished.
Choose **Advanced → Go to … (unsafe)**. The code is open source in this repo, so you can read
exactly what it does. In practice it only works inside the `Ponton` folder.

## Household
Share the `Ponton` folder with your spouse as **Editor**. They use the Sheets app as usual. The
timer and edit triggers run under **your** account, whoever makes the edit, so they don't
authorize anything.

## Limits worth knowing (Google's free-account quotas)
- Triggers can run for 90 minutes a day in total, and each run can last up to 6 minutes. Processing
  a household's statements takes seconds.
- If Google changes the permissions the script needs, the next run asks you to approve again.
