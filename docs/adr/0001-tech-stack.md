# ADR-0001: Tech stack

- **Status:** Superseded by [ADR-0008](0008-platform-google-sheets.md) (2026-12-18)
- **Date:** 2026-12-18
- **Amends:** SPEC §2.1 (chooses the framework the spec left open)

## Context
SPEC §2.1 asks for TypeScript (strict), Vite, and React or Svelte, chosen on the quality of fluid,
Apple-style motion and gestures. The app must feel like a first-party iOS app: interruptible
springs, sheets with detents, swipe rows, and large titles that collapse.

## Decision

| Area | Choice | Version / license at decision time | Reason |
|---|---|---|---|
| UI | React | 19.3.1, MIT | The most mature gesture and spring ecosystem, and the largest contributor pool for an open-source project. |
| Motion and gestures | Motion (formerly Framer Motion) | 15.0.3, MIT | Interruptible springs, drag that hands velocity into a spring, and layout animations. Sheets, swipe actions and pull to refresh all build on one library. |
| Routing | React Router (library mode) + `404.html` SPA fallback | 8.5.5, MIT | Works on GitHub Pages; offline navigation goes through the service worker. |
| UI state | Zustand | 5.1.0, MIT | Small and simple. |
| Cache | Dexie (IndexedDB) | 4.4.7, Apache-2.0 | `liveQuery` lets the UI read straight from the cache. Apache-2.0 is compatible with an MIT project. |
| Validation | Zod | 4.6.7, MIT | Zod 4 can emit JSON Schema, so `schemas/normalized-statement.schema.json` is generated from the same source the app uses. |
| YAML | `yaml` (eemeli) | 2.9.1, ISC | Its Document API keeps comments and key order on write-back, so hand edits survive. |
| CSV | Papa Parse | 5.7.2, MIT | Robust parsing of quoted and odd bank CSVs. |
| OFX/QFX | In-house parser | — | OFX 1.x is SGML, not XML, and existing libraries are thin and poorly maintained. A small parser with fixtures is safer. |
| Zip | fflate | 0.8.4, MIT | Small and fast, for backups and export. |
| Charts | d3-scale, d3-shape (+ d3-array), hand-written SVG | 4.0.3 / 3.2.1, ISC | Per spec: an Apple Stocks/Health look, not a chart-library look. |
| PWA | vite-plugin-pwa (Workbox), `registerType: 'prompt'` | 2.0.0, MIT | Update banner, no silent reloads. |
| Tests | Vitest, fast-check, Testing Library, Playwright (Chromium) | — | Property tests for money and dedupe. Safari and iOS behavior is verified on real devices by the owner. |
| Tooling | npm, Node 22 LTS, ESLint (typescript-eslint strict) + Prettier, lefthook, gitleaks | — | Lowest friction for people who fork it. |

Versions were read from the npm registry on 2026-12-18 and are pinned in the lockfile in Phase 1.

Svelte was rejected. Its built-in springs are good, but drag-to-spring handoff and sheet detents
would have to be written by hand, and it has fewer contributors.

## Consequences
- React's runtime is larger than Svelte's. That's acceptable for an installed PWA served from cache.
- Phase 0 is written in dependency-free JavaScript on purpose (it's a throwaway spike). Phase 1
  builds this stack at the repo root.
