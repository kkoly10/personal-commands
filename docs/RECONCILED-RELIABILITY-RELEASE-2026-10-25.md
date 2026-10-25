# Reconciled reliability release — October 25, 2026

Base main: 5e69cba4d5b628078ea714ebc42837a912fba7b0. Origin fixes: 8f0be72531bb8be319655da2bce093d67b4d768c.

The four fixes preserve explicit nested operation IDs, failed-command outcomes, task diagnostic recovery and read-versus-execute semantics. Reconciliation retains PR 30 consent metadata, its immutability, maintenance-receipt handling and effective-authority checks. No installed permission settings are changed.

Mac validation: 48 focused tests passed, and full agent suite 933 passed / zero failed / 152 explicitly skipped. Windows native validation and installed acceptance remain pending at this checkpoint. Skips are not passes.

The owned-device harness is agent/scripts/qualify-reconciled-workflows.mjs. It requires an exact installed source SHA and one of two explicit development devices. It never selects the Windows upgrade computer. Three catalogs: code/test/Git/browser/API/SQLite; one-time migration plus partial-failure diagnosis/replay; local app release/restart with preserved database readback. These are complete bounded development fixtures, not qualification of every hosted provider, physical phone network transition or production deployment.

Release records will distinguish repository publication, installed runtime, connected tool tests and actual application postconditions. No false-success or duplicate-write claim extends beyond the observed cases.

At the start of this turn, actual cloud calls and Vercel polling logs showed CONNECTION_DATABASE_TIMEOUT/UNAVAILABLE. Connectivity later recovered without configuration changes. No root cause or repair is claimed for that transient outage. This remains an operational reliability observation.
