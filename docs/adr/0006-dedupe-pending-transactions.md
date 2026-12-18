# ADR-0006: Dedupe — import posted transactions only, and review likely duplicates

- **Status:** Proposed (finalized in Phase 2)
- **Date:** 2026-12-18
- **Amends:** SPEC §4.2 (Dedupe)

## Context
The spec fingerprints transactions without a FITID by hashing (account, date, amount, normalized
payee, occurrence index that day). Two real-world cases break that:
1. **Pending → posted.** When a pending transaction posts, banks often change its date, amount
   (tips, holds) and descriptor, so the posted version fingerprints differently and imports twice.
2. **Partial-day downloads.** If one download covers part of a day and a later one covers all of
   it, the "occurrence index" of same-day, same-amount transactions shifts.

## Decision (proposed)
- Import **posted** transactions by default. Pending rows in a statement are shown but not
  written; a setting can override this.
- Keep FITID as the primary key and the fingerprint as the secondary key.
- Add a **likely-duplicate** check: same account, same amount, dates within ±3 days, payees
  similar. A match isn't dropped silently; it's flagged in the review sheet with "Skip / Keep both".

## Consequences
Overlapping downloads stay harmless. Close calls go to the review sheet instead of being decided
silently.
