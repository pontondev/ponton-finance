# Phase 0 test plan: Google Sheets + Apps Script spike

**Goal:** prove the core loop works on your devices before building the real thing.
Drop a file → it gets processed with no device on → you approve on your iPhone → the dashboard updates.

**Time:** about 10 minutes of setup on the Mac, then about 20 minutes on the iPhone (mostly waiting
for the 5-minute timer). Everything uses **synthetic sample data**; no real statements.

## A. Setup (Mac, in a browser)
1. Open `Ponton/Ponton Spike` in Google Drive. (If it doesn't exist yet, create a blank Google Sheet
   with that name. `setup` puts it in a `Ponton` folder for you.)
2. In the sheet, choose **Extensions → Apps Script**. Delete everything in `Code.gs` and paste in
   the whole of [`spike/sheets/Code.js`](https://raw.githubusercontent.com/pontondev/ponton-finance/claude/dazzling-shannon-l4e6tb/spike/sheets/Code.js).
   Save with ⌘S.
3. Click the **gear (Project Settings)** and check **Time zone** is Honolulu (or wherever you are).
   The spreadsheet will be set to match.
4. Back in the editor, make sure the function dropdown (next to Run) says **`setup`**, then click **Run**. Approve the
   permission prompts:
   - **Review permissions** → pick your account.
   - "**Google hasn't verified this app**" → **Advanced → Go to Ponton Spike (unsafe)**. It's your
     own script, so Google can't have verified it.
   - **Allow.** It asks for Sheets, Drive, and "run when you are not present" (for the timer).
5. Check the result in the sheet: tabs **Home, Review, Transactions, Log**, plus a toast saying
   "Setup done". In Drive, a **Ponton** folder now holds the sheet and the `Inbox`, `Archive` and
   `Samples` folders.

## B. iPhone (the real test)
You need the Google Drive and Google Sheets apps installed and signed in.

6. **Drop:** in the **Drive app**, open `Ponton/Samples`, then on `sample-checking-1.csv` tap
   **⋯ → Move** and choose `Ponton/Inbox`. Note the time.
7. **Wait for the timer:** in the **Sheets app**, open *Ponton Spike* on the **Home** tab and don't
   touch anything. Within about 5 minutes, **Last Inbox run** shows a time ending "(timer)", and the
   **Review** tab has **10 rows**. In Drive, the file has moved to `Archive` and been renamed
   `2026-11_sample-checking-1.csv`.
8. **Run on demand from the phone:** on Home, tick **Process Inbox now**. Within a few seconds the
   box should untick and **Last Inbox run** should end "(checkbox)". *Write down whether it did.*
9. **Approve from the phone:** on **Review**, tick **Approve** on 3 rows, then tick the checkbox in
   **A1** (top-left). *Write down whether the rows moved to Transactions within seconds* (that's the
   edit trigger) *or only after a few minutes* (that's the timer fallback; the Log shows
   "timer (fallback)").
10. **Change a category:** on one Review row, change the Category dropdown. *Write down how easy that was.*
11. **Dashboard:** on **Home**, do the chart and "Net, all time" show and update after approving?
12. **Dedupe:** move `sample-checking-2.csv` into Inbox and wait. Review should gain exactly **4**
    rows. The Log should say "7 rows, 4 new to Review, 3 duplicates skipped".
13. **Menu:** is there a **Ponton** menu anywhere in the Sheets app? Also check the **Log** tab:
    is there an `onOpen` row from when you opened the sheet on the phone?
14. **Junk file:** put any photo into Inbox. It should stay there, with one "skipped file" Log row.

## C. iPad and Mac (quick)
- iPad: repeat steps 9–11 in the Sheets app.
- Mac: reload the sheet in a browser. You should see a **Ponton** menu next to Help. Try
  **Ponton → Process Inbox now**.
- If you use **Google Drive for desktop** on the Mac, drag a sample from Finder into `Inbox` once.
  To re-test with a file that's already been imported, move it from `Archive` back to `Inbox`; it
  should import 0 new rows.

## D. Optional: household
Share the **Ponton** folder with your spouse as **Editor**. On their phone they tick an Approve box
plus A1. In Transactions, does the **Approved by** column show their account or "(not available)"?

## What to send back
Short answers are fine:
1. Step 7: did the timer pick up the file? Roughly how many minutes?
2. Step 8: did the checkbox run it from the phone?
3. Step 9: did the approval happen in seconds, or only through the fallback?
4. Step 10: how was approving and recategorizing on the phone? Rate it 1–5, with a sentence.
5. Step 11: does the chart show on the phone?
6. Step 13: menu on the phone yes or no? Is there an `onOpen` Log row from the phone?
7. Step 12: did dedupe give exactly 4?
8. Anything that errored. A **screenshot of the Log tab** helps; it has no personal data. Don't
   screenshot Transactions, because the *Approved by* column holds email addresses.

## Cleanup
After Phase 0, open the Apps Script editor, go to **Triggers** (clock icon) and delete both
triggers. Then **move the spike's `Ponton` folder to the trash**; Drive keeps it for 30 days. Phase 1
builds the real workbook from scratch.
