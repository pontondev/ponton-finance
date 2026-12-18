# Phase 0 on-device test plan

Goal: decide how Ponton signs in to Google (ADR-0003), and confirm that Drive read/write and Inbox
change detection work from an iPhone Home Screen app, an iPad, and a Mac.

Time: about 30 minutes for iPhone, 10 minutes each for iPad and Mac.

## Before you start (one time)
1. **Turn on GitHub Pages:** in the repo, go to *Settings → Pages → Build and deployment → Source* and
   select **GitHub Actions**.
2. **Deploy:** merge the Phase 0 branch into `main` (the workflow runs on its own). Or, under
   *Settings → Environments → github-pages*, allow the branch, then run *Actions → Deploy Phase 0
   spike → Run workflow* on it. The site is at <https://pontondev.github.io/ponton-finance/>.
3. **Google client:** follow [SETUP-GOOGLE.md](../SETUP-GOOGLE.md). Copy the client ID, and the
   client secret if you'll test method C.
4. Keep a **test file** ready in the Files app, for example a photo or a text file named
   `test-drop.txt`. Don't use a real statement; its name ends up in the report.

## iPhone (the one that matters most)
1. Open the site in Safari, then *Share → Add to Home Screen*. From here on, open it only from the
   **Home Screen icon**. The page header should say "Home Screen app".
2. **Setup:** paste the client ID (and the secret, for C) and tap **Save**.
3. **Method A (popup):** tap **A**. Write down what you see: a popup sheet, a blank screen, nothing,
   or being sent to Safari. If it signs in, the log shows the seconds it took. Wait up to 60 seconds.
4. **Sign out and revoke**, then **Method B (redirect):** tap **B**. Sign in and get past the
   "Google hasn't verified this app" screen (*Advanced → Go to Ponton*). Note whether you land back
   **inside the Home Screen app** or in Safari.
5. Signed in with whichever method worked, tap **Run steps 1–3**. You should get three green
   checks: folder created, vault.json matches, watching.
6. **Inbox test:** open the **Google Drive app**, go to `Ponton/Inbox`, and upload the test file.
   Switch back to Ponton. It checks on its own when it returns to the foreground. If nothing shows,
   tap **4 · Check Inbox**. You should see `1 in Ponton/Inbox: "test-drop.txt"`.
7. **Cold launch:** swipe Ponton away in the app switcher, wait 10 seconds, and reopen it. The log
   says either "Session survived" or "No session token". If you have no session, sign in again
   with your best method and note the seconds and the number of taps.
8. **Method C (remember this device):** tap **C** and approve. Then swipe the app away and reopen
   it. Expected: "C: silent refresh on launch took X s with no tap". If you see a TypeError
   instead, the browser can't renew sign-in from this app, and C is out.
9. Tap **5 · Concurrency probe**.
10. **Optional, but useful:** leave the app closed for more than an hour, then reopen it and note
    what happens.
11. Tap **Copy report** and paste it into the chat, along with your notes from steps 3, 4 and 7.

## iPad
Repeat steps 1–4, 7 and 11. Mention whether it ran in Split View or full screen.

## Mac
1. Safari: open the site, then *File → Add to Dock*. Open it from the Dock and repeat steps 2–4, 7
   and 11.
2. Also try method B once in a regular Safari tab.

## Household (optional now; required before Phase 1 ends)
Share the `Ponton` folder with your spouse as Editor and add them as a test user. On their phone,
install the app, sign in with their account and tap **1 · Find or create**. The log should say
**SHARED WITH ME**. Then have them tap **2 · Write and read vault.json** and send their report too.

## What I need back
- The copied report from each device. It contains no tokens, IDs or email addresses; the app strips
  them before display.
- One line per sign-in method per device: *worked / didn't, what you saw, seconds, taps*.
- Your gut check: is the best method acceptable to repeat every time you open the app?
