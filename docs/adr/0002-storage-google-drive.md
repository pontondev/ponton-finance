# ADR-0002: Google Drive as the v1 storage backend

- **Status:** Accepted (owner's decision, 2026-12-18)
- **Date:** 2026-12-18

## Context
The vault has to be reachable from iPhone, iPad and Mac with no paid services, no server and no
NAS. The owner wants opening the app to be as easy as opening Monarch.

Options considered:
1. **Native Apple app + iCloud.** Ruled out because the Apple Developer Program costs $99/yr, and
   free personal-team builds expire after 7 days.
2. **PWA + Google Drive** (the spec's choice).
3. **PWA + Dropbox.** Dropbox's PKCE flow can issue refresh tokens to a browser app with no client
   secret, so each device would sign in once. It also has an app-folder permission and conditional
   writes by revision.
4. **A free hosted backend** (Cloudflare, Supabase). More moving parts, and the data leaves storage
   the user controls.
5. **Mac as the server.** Only works while the Mac is on and reachable, which makes it a NAS in practice.

## Decision
Keep **Google Drive**, as the spec says. The owner chose it knowing the trade-offs below.

## Consequences
- **Sign-in friction is the main risk.** Without a backend, Google issues browser apps short-lived
  access tokens and no refresh token, and renewing one needs a user gesture. Phase 0 measures how
  much this hurts on iOS and ADR-0003 records the method chosen.
- **The `drive` scope is restricted.** That's fine for each user's own OAuth client kept in
  Testing status (test users only), but the app can't be offered as a verified public client
  without Google's security assessment.
- **Writes aren't compare-and-swap** unless Phase 0 shows Drive enforcing `If-Match`. Sync must
  re-check the file `version` after writing and merge rows by stable id (spec §2.4).
- **File ownership.** In personal Google accounts, files a spouse creates inside the shared folder
  are owned by the spouse. VAULT-FORMAT.md will document this.
- The `StorageProvider` interface stays, so a Dropbox or other provider can be added later without
  touching app logic.

## Sources
- Google Identity Services token model (no refresh token; renewal needs a user gesture):
  https://developers.google.com/identity/oauth2/web/guides/use-token-model (via search, 2026-12-18)
- Testing status: authorizations and refresh tokens expire after 7 days; limit of 100 test users:
  https://support.google.com/cloud/answer/15549945 (via search, 2026-12-18)
- Apple free provisioning profiles expire after 7 days:
  https://developer.apple.com/support/compare-memberships/ (via search, 2026-12-18)
