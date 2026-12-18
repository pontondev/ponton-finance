# ADR-0007: Retirement — add CRSC alongside CRDP

- **Status:** Proposed (finalized in Phase 5, with every rule checked against current DFAS/VA sources)
- **Date:** 2026-12-18
- **Amends:** SPEC §6 (VA compensation and offset)

## Context
The spec compares Concurrent Retirement and Disability Pay (CRDP) with the VA waiver of retired
pay. Combat-Related Special Compensation (CRSC) is the other main way to restore retired pay that
the VA waiver offsets. A member eligible for both chooses one, and an omitted option can mean a
materially wrong net income estimate.

## Decision (proposed)
Model CRSC as a third option next to CRDP and the waiver. When the member's inputs make both
possible, show both side by side and explain the choice. Eligibility thresholds, tax treatment,
and the election rules are taken from current official sources in Phase 5, not from memory.

## Consequences
One more input: the portion of the VA rating that is combat-related. The disclaimer stays: estimates
only, verify with DFAS/RSO.
