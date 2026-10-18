# Personal Commands — current project status

Updated October 17, 2026 (America/New_York).

## Current position

The personal Mac agent is installed and usable. Full Control and owner trust are
enabled; the live emergency marker and abnormal hold are absent. Installed
executable source is `c5928eb17540a58cd73ee80cdeed2e7610a427fe`.
The latest engineering evidence was pushed in `05ef3d9` on
`fix/operational-tool-hardening-20261016`. This status update follows that commit.

**G2 is deferred again at the owner's request because the owner is away from the
Mac. It is not complete.** Its checkpoint and completed evidence are retained.
Do not resume its tests, restart the Mac or repeat the accepted hosted workflow
until the owner resumes G2. This deferral does not disable normal agent use.

## Roadmap position

| Area | Current position | What remains |
| --- | --- | --- |
| G0 / G1: integrated source and owner control | Current release installed; Full Control and repaired stop-state handling working | Broader gate acceptance remains open; physical owner controls are not certified by automated fixtures |
| G2: full-stack qualification | **Owner-deferred.** FS-9 representative workflow accepted; real ChatGPT and controlled connection recovery passed | Actual reboot/login, confirmed cellular conditions and remaining FS-6/FS-8 scope |
| G3: concurrency, durable tasks, personal routines | Runtime implemented and installed; distinct credential fixtures, ownership, checkpoints, browser and deterministic Mail/download checks passed | Actual separately authenticated ChatGPT/Claude concurrency and physical Personal routines/Private Human acceptance; disclosed AUTH-06 Trusted Host limitation |
| G4: remote experience and integrations | Mixed partial implementation, scaffolds and unbuilt work | Saved routines/scheduling, phone/PWA experience, remote viewer/input/handback and remaining integrations |
| G5: Personal Assistant 1.0 reliability | Controlled 100-task catalog: 99 first-attempt successes; all 100 completed over 101 attempts | Daily-use soak and full restart/device acceptance; not yet a 1.0 reliability certification |
| G6 / G7 | Deferred | Commercialization and broader platform expansion follow demonstrated personal utility |

Gate names describe scope, not a completion percentage. The ledger tracks 61
workstreams across eight gates and preserves 1,169 source requirement fragments.
Only FS-9 has formal CLOSED status in the current workstream ledger; many other
capabilities have installed partial acceptance. A passed unit suite is not used
to close their unverified real-world criteria.

## Last completed verification

- 484 source unit/integration tests passed; zero failed/cancelled/skipped.
- 204 JavaScript modules and dependency pins checked.
- Swift native stop fixture compiled; 17 isolated checks passed.
- 115 tools discovered; final tunnel doctor passed 14 checks.
- Real ChatGPT completed health, Node execution, file write and readback.
- A 25-second pause of the actual tunnel recovered. A lost MCP response after a
  committed append replayed without duplication; changed payload was refused.
- Installed Control UI showed Full Control enabled, Running and Resume disabled.

These are the latest verified results, not a claim that tests were rerun for
this documentary deferral. No runtime source or installation changed here.

## Documentation and evidence

- [Roadmap ledger](ROADMAP-STATUS.json): current per-workstream state, evidence and owner deferrals.
- [Scope register](SCOPE-CHANGE-REGISTER.json): additions and acceptance records.
- [G2 ChatGPT/recovery report](G2-CHATGPT-RECOVERY-2026-10-17.md) and [evidence](evidence/2026-10-17/g2-chatgpt-recovery-followup.json).
- [G3 installed report](G3-RUNTIME-QUALIFICATION-2026-10-17.md) and [evidence](evidence/2026-10-17/g3-runtime-installed-acceptance.json).
- [FS-9 accepted hosted workflow](G2-PREVIEW-QA-2026-10-17.md).

Older dated reports preserve intermediate failures and superseded checkpoints.
Read this page and the latest fields in the ledger for current execution status.
The unrelated untracked Mail evidence remains preserved and excluded from these
documentation commits.

## Recommended next work while the owner is away

The next useful engineering slice is G4's saved routines and scheduling
(`AUTO-03`), building on the installed deterministic Mail/download engine.
That work can be developed and tested remotely. It has not started as part of
this status request. G3's physical acceptance and the owner's deferred G2 tests
remain saved separately.
