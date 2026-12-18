# ADR-0005: Content Security Policy on GitHub Pages

- **Status:** Superseded by [ADR-0008](0008-platform-google-sheets.md) (2026-12-18)
- **Date:** 2026-12-18
- **Amends:** SPEC §8 ("set a strict Content Security Policy")

## Context
GitHub Pages can't set custom HTTP response headers. A CSP can only be delivered through
`<meta http-equiv="Content-Security-Policy">`, and browsers ignore some directives when the policy
comes from a meta tag: `frame-ancestors`, `report-uri`/`report-to`, and `sandbox`. COOP and HSTS
headers can't be set either.

## Decision
- Deliver the CSP through a meta tag that allows only `'self'` plus the Google origins the app
  needs: `https://accounts.google.com/gsi/client` (script), `https://accounts.google.com/gsi/style`
  (style), `https://accounts.google.com/gsi/` (frame and connect), `https://www.googleapis.com`
  (Drive), and `https://oauth2.googleapis.com` (token endpoint, only if ADR-0003 picks method C).
- No inline scripts and no `eval`. Styles come from files.
- Clickjacking defense: the app checks `window.top !== window.self` at startup and refuses to render.

## Consequences
- There is no framing protection at the header level and no CSP violation reporting. That's
  acceptable: the app handles no third-party content, and all data comes from the user's own Drive.
- A fork deployed to a host that supports headers (Cloudflare Pages, Netlify) can add a `_headers`
  file. Documented in README.

## Sources
- GIS CSP guidance: https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid
  (via search, 2026-12-18). It lists `script-src https://accounts.google.com/gsi/client;
  frame-src https://accounts.google.com/gsi/; connect-src https://accounts.google.com/gsi/`, plus
  `style-src https://accounts.google.com/gsi/style`.
