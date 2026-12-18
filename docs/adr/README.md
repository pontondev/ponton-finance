# Architecture Decision Records

Each ADR records one decision: its context, the decision itself, and the consequences. ADRs are not
rewritten after they are accepted. To change a decision, write a new ADR that supersedes the old one.

`docs/SPEC.md` is the original specification, saved verbatim. Where an ADR amends the spec, the
**Amends** line names the section it changes.

| ADR | Title | Status | Amends |
|---|---|---|---|
| [0001](0001-tech-stack.md) | Tech stack | Accepted | §2.1 |
| [0002](0002-storage-google-drive.md) | Google Drive as the v1 storage backend | Accepted | — |
| [0003](0003-google-auth-method.md) | Google auth method in a backend-less PWA | Proposed (awaiting Phase 0 results) | §2.3, possibly §8 |
| [0004](0004-icon-set.md) | Icon set: Phosphor | Accepted | §7 |
| [0005](0005-csp-on-github-pages.md) | Content Security Policy on GitHub Pages | Accepted | §8 |
| [0006](0006-dedupe-pending-transactions.md) | Dedupe: posted-only import and likely-duplicate review | Proposed (Phase 2) | §4.2 |
| [0007](0007-retirement-crsc.md) | Retirement: add CRSC alongside CRDP | Proposed (Phase 5) | §6 |

Template: Title · Status · Date · Context · Decision · Consequences · Sources.
