# Setting up Google for Ponton

> **Draft (Phase 0).** These steps describe the Google Cloud console's "Google Auth Platform"
> pages as they were understood on 2026-12-18. They have **not** been checked against live
> screenshots yet; Google's pages couldn't be fetched from the build environment. If a screen
> doesn't match, note what you see. Screenshots are added in Phase 1.

Ponton has no server. Each person or household creates its own free Google Cloud **OAuth client**,
and Ponton uses it to reach your Drive from your own browser. Nothing goes through anyone else's
servers, and you don't need billing.

## Why Ponton asks for full Drive access

Ponton requests the `drive` scope ("See, edit, create, and delete all of your Google Drive files").
The narrower `drive.file` scope only lets an app see files **it** created. Statements you drop into
`Ponton/Inbox/` from the Drive app or Finder would be invisible to Ponton, and the Inbox workflow
wouldn't work.

What that means in practice:
- The token stays in your browser and goes only to Google. Ponton has no backend to send it to.
- The code is open source, so you can read exactly what it touches. In practice it only works inside
  the `Ponton` folder.
- Google classifies `drive` as a **restricted** scope. That's why your client stays in **Testing**
  status with your household added as test users, and why Google shows an "unverified app" warning
  when you sign in.

## Steps

1. **Create a project.** Go to <https://console.cloud.google.com/>, open the project picker, choose
   **New project**, and name it `Ponton`. No billing account is needed.
2. **Enable the Drive API.** Go to *APIs & Services → Library*, search for **Google Drive API**, and
   choose **Enable**.
3. **Configure the consent screen.** Go to *Google Auth Platform* (also reachable from *APIs &
   Services → OAuth consent screen*) and choose **Get started**:
   - App name: `Ponton`. User support email: your address.
   - Audience: **External**.
   - Contact email: your address. Accept the policy, then **Create**.
4. **Add test users.** Go to *Google Auth Platform → Audience*. Leave **Publishing status** as
   **Testing**. Under **Test users**, choose **Add users** and add your Google account and your
   spouse's.
5. **Register the Drive scope.** Go to *Google Auth Platform → Data Access → Add or remove scopes*,
   add `https://www.googleapis.com/auth/drive`, and save.
6. **Create the OAuth client.** Go to *Google Auth Platform → Clients → Create client*:
   - Application type: **Web application**. Name: `Ponton web`.
   - **Authorized JavaScript origins:** `https://pontondev.github.io`
   - **Authorized redirect URIs:** `https://pontondev.github.io/ponton-finance/` (exact, including
     the trailing slash. The Phase 0 page shows the exact values under *Setup*.)
   - Choose **Create**. Copy the **Client ID**.
   - **Phase 0, method C only:** also copy the **Client secret** now. Google may show it only once.
7. Changes can take a few minutes to take effect. If sign-in says `redirect_uri_mismatch`, wait
   and check the URI for a missing trailing slash.

If you deploy your own fork, use your own Pages origin and path in step 6.

## Limits of Testing status
- Up to **100 test users**.
- Each authorization (and any refresh token) **expires 7 days** after consent, so expect to
  re-approve access about once a week. ADR-0003 records how Ponton handles this.

## Sharing with a spouse
1. Add them as a test user (step 4).
2. In Google Drive, share the `Ponton` folder with them as **Editor**.
3. They open Ponton, sign in with their own account, and Ponton finds the vault under
   *Shared with me*.

Files they create inside the shared folder are owned by their account. That's how personal Google
Drive works.
