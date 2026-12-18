# Architecture Decision Records

Each ADR records one decision: its context, the decision itself, and the consequences. ADRs are not
rewritten after they are accepted. To change a decision, write a new ADR that supersedes the old one.

`docs/SPEC.md` is the original specification, saved verbatim. `docs/PLAN.md` is the current build plan. Where an ADR amends the spec, the
**Amends** line names the section it changes.

| ADR | Title | Status | Amends |
|---|---|---|---|
| [0001](0001-tech-stack.md) | Tech stack (PWA) | Superseded by 0008 | §2.1 |
| [0002](0002-storage-google-drive.md) | Google Drive as the v1 storage backend | Accepted | — |
| [0003](0003-google-auth-method.md) | Google auth method in a backend-less PWA | Superseded by 0008 | §2.3 |
| [0004](0004-icon-set.md) | Icon set: Phosphor | Superseded by 0008 | §7 |
| [0005](0005-csp-on-github-pages.md) | Content Security Policy on GitHub Pages | Superseded by 0008 | §8 |
| [0006](0006-dedupe-pending-transactions.md) | Dedupe: posted-only import and likely-duplicate review | Proposed (Phase 2) | §4.2 |
| [0007](0007-retirement-crsc.md) | Retirement: add CRSC alongside CRDP | Proposed (Phase 5) | §6 |
| [0008](0008-platform-google-sheets.md) | Platform: Google Sheets + Apps Script instead of a PWA | Accepted | §1, §2, §5, §7, §8, §9 |

Template: Title · Status · Date · Context · Decision · Consequences · Sources.
