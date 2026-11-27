# Windows cold-recovery readiness dictionary correction

This is a follow-up within the [Windows cold coordinator recovery workflow](WINDOWS-COLD-COORDINATOR-RUNBOOK-2026-11-15.md).

## Observed problem

On November 27, 2026, the GK target was connected and answering ordinary Personal Commands requests on source `8aee0a9af516087759a3f301044e28a6beb7da6c`. Its pinned recovery coordinator continued reporting `committed_target_unverified`, leaving the saved maintenance broker disabled.

The native lifecycle reader returns a `System.Collections.Hashtable`. The coordinator's `Property-Value` used `PSObject.Properties`, which does not expose those dictionary keys. A live bounded observation confirmed a connected status key with no corresponding adapted status property.

## Change

Read `IDictionary` keys before the existing object-property lookup. The existing target readiness predicates and signed recovery controls are unchanged. No installed runtime, sealed coordinator, request, original receipt, or custody record is overwritten by this source change.

## Verification

The same regression fixture ran on the actual Windows PC with Windows PowerShell 5.1. It invokes the real lifecycle function against synthetic dependencies and tests its returned Hashtable, object and ordered dictionary forms, nested values, identity/source failures and present repair markers.

- Original coordinator: 41 passed, 36 failed; the actual lifecycle returns the expected connected Hashtable, but readiness rejects it.
- Corrected coordinator: 77 passed, 0 failed.
- The repository Node test wrapper also passed on Windows: 1 test, 1 passed, 0 skipped.
- Mac source checks: patch application, whitespace, Node syntax and roadmap integrity passed. Windows-only semantics are established by the Windows execution.
- Independent source and fixture review found no concrete blocker.

| Input | SHA-256 |
| --- | --- |
| Original coordinator | c924c2535c5b4f474d81eff7063ce8f141e3f6c5e34eedf1c500eb3ccf729d26 |
| Corrected coordinator | e2226e3900c7eb32d7e245929b1d05c0c4c797b08ae23afc324f66aa74659e28 |
| Regression fixture | c265ac3fb78d79ac078fec30d5c47f746c66cbef7555efc9bd9fd95e1353477b |
| Pinned lifecycle source | 42f73bddb748680d51cce2eb4b8a1a23d8072b157826f0e2cdbcc74b1ccb1ef4 |

## Delivery boundary

This source correction prevents the dictionary mismatch in future qualified coordinator builds. It does not retrofit the already sealed transaction. That transaction needs a separately qualified, owner-authorized finalization operation preserving its existing signed inputs and historical receipt. Native finalization and the controlled reconnect acceptance are tracked separately. This finding does not identify the earlier worker startup exit's cause.
