# ADR-0003: Google auth method in a backend-less PWA

- **Status:** Superseded by [ADR-0008](0008-platform-google-sheets.md) (2026-12-18)
- **Date:** 2026-12-18
- **Amends:** SPEC §2.3. Possibly §8, if method C wins.

## Context
The app has no server. It must get a Google access token with the full `drive` scope inside an iOS
Home Screen web app, an iPad, and Mac Safari. Known constraints:

- The GIS token model issues **no refresh token**, and new tokens must be requested from a user
  gesture. Google removed automatic silent refresh.
- Home Screen apps on iOS keep their own storage, separate from Safari, so a Google session in
  Safari does not carry over. iOS also discards backgrounded apps from memory, and that clears
  `sessionStorage`.
- Popups have historically failed inside iOS standalone web apps, while redirects worked. I found
  no authoritative statement about current iOS.
- Google's implicit (`response_type=token`) redirect flow still works, but Google's own docs call
  it discouraged and it is forbidden in OAuth 2.1.
- Google's token endpoint lists `client_secret` as **required** for the authorization-code grant,
  even with PKCE (PKCE methods `plain` and `S256` are supported).
- While the OAuth client is in **Testing** status, authorizations and refresh tokens expire
  **7 days** after consent.

## Candidates tested in Phase 0 (`spike/phase0/`)

| | Method | Token lifetime | Where the token lives | Re-auth on cold launch |
|---|---|---|---|---|
| A | GIS token client (popup) | short-lived access token | memory / sessionStorage | tap → popup → token |
| B | Implicit redirect (`response_type=token`) | short-lived access token | sessionStorage | tap → full-page redirect → back |
| C | Authorization code + PKCE + the user's own client secret, `access_type=offline` | refresh token, valid up to 7 days in Testing | localStorage / IndexedDB on the device | **none**, a silent refresh until the 7-day expiry |

Method C is listed because it is the only one that can open without any tap. It needs the user to
paste their client secret into the app. The secret belongs to the user's own client and stays on
their device, but the stored refresh token breaks spec §8 ("memory or sessionStorage only"). Choosing C
needs the owner's explicit sign-off.

## Evaluation criteria (measured on device)
1. Works at all inside an iPhone Home Screen app (iOS version recorded).
2. Time from tap to usable token after a cold launch (spec target: under 5 seconds).
3. Whether the session survives the app being swiped away and reopened.
4. Number of taps per cold launch.
5. Behavior on iPad and Mac Safari (both installed to the Dock/Home Screen and in a tab).

## Decision
_Pending: filled in from the Phase 0 report._

## Sources (retrieved 2026-12-18 through web search; direct fetches of Google's hosts were blocked by the build environment's network policy)
- Token model: https://developers.google.com/identity/oauth2/web/guides/use-token-model
- How user authorization works: https://developers.google.com/identity/oauth2/web/guides/how-user-authz-works
- Client-side (implicit) flow: https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow
- OpenID Connect reference (token endpoint, client_secret required, PKCE methods): https://developers.google.com/identity/openid-connect/reference
- Web server flow (`access_type=offline`): https://developers.google.com/identity/protocols/oauth2/web-server
- Testing status (7-day expiry, 100 test users): https://support.google.com/cloud/answer/15549945
- iOS standalone sign-in reports (community, dated): https://github.com/firebase/firebase-js-sdk/issues/77
