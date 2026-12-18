# ADR-0004: Icon set — Phosphor

- **Status:** Superseded by [ADR-0008](0008-platform-google-sheets.md) (2026-12-18)
- **Date:** 2026-12-18
- **Amends:** SPEC §7 (chooses the icon set the spec left open)

## Context
SF Symbols' license limits them to apps on Apple platforms, so a web app can't use them. The spec
asks for an MIT- or ISC-licensed set with a similar line weight.

## Decision
Use **Phosphor Icons** (`@phosphor-icons/react` 2.1.10, MIT, per the npm registry on 2026-12-18).

- Every icon comes in several weights, including **regular** and **fill**. iOS tab bars show an
  outlined symbol when a tab is unselected and a filled one when it's selected. Phosphor can match
  that with the same glyph; Lucide (ISC) has no fill weight.
- The **light** and **regular** weights come close to SF Symbols' regular weight at body sizes.
- It's tree-shakable, so only the icons used are bundled.

## Consequences
- Some finance-specific icons may be missing. Any custom icon is drawn on Phosphor's 256-unit
  grid with matching strokes, under `src/ui/icons/`.
