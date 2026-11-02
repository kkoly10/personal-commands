# Shared fleet candidate G2

Source `56bbfa3c6032e132e4f549ca64a855c8ca0b8107` is frozen, reconciled with current main and the Mac's installed source 880 repairs. All three owner-development archives are built and independently verified. **No G2 release has been offered or installed.** Initial Mac/MRO adoption, native Windows handoff and website installer selection remain open.

## Qualified artifacts

| Platform | Bytes | Archive SHA-256 | Executable tree |
| --- | ---: | --- | --- |
| Windows x64 | 39,456,957 | `348f96a465e62744e1037aa9bc40fd2e50e34e3253989f57d7f9c176dccde54d` | `e02a3b7e46414acb96fcd1696d5b3501acaac63f44ad3cb82d14d548206c4a0a` |
| macOS ARM64 | 43,996,017 | `243f96307eb04f596a4055267100f176424c955e421ca9b6cc2b7e1448ab022e` | `eff6941acfada2f0b88f6b7b5ccdefe29729ef6b94fea0066f1e7d8f5e86b1a8` |
| Linux x64 browser worker | 50,170,712 | `2ca5631d61774470f54eb6f7df834c4c05ddca91ff28e955fe3345466b2c4474` | `bcbfcb2fcb8e39d49bdb2eb4f06a5cc2c35247ae06ff31f8e6cc47f532fb4a4b` |

All use official Node 24.22.2 and locked dependencies. The Mac retains the exact source 880 native9 root; its copied helpers were neither executed nor rebuilt. The Windows protected bundle changes only broker f7ee→9b8e on CDD; MRO additionally needs its older ProcessHost and signed-driver library upgraded. Linux has no native desktop helper inventory.

The [Windows package receipt](evidence/2026-11-02/fleet-g2-56bbfa3/windows-package.json), [Mac receipt](evidence/2026-11-02/fleet-g2-56bbfa3/mac-package.json) and [Linux handoff index](evidence/2026-11-02/fleet-g2-56bbfa3/linux-package.json) retain local paths to complete raw outputs. Those paths are provenance, not portable download links. Full artifact extraction/profile readbacks pass. Mac additionally passes an independent local check of all 1,997 files and modes; all 766 source blobs remain stable. Linux verifies 801 canonical blobs before/after and real independent Python 3.12.3 acceptance.

## Verification and preserved failures

- Mac composed package: 116 passed, zero failures/skips; full static check passed. Earlier focused candidate: 76/76 and 20 syntax checks.
- Linux focused candidate:75 passed, zero failures, one explicit Mac Terminal skip.
- Windows G2 PowerShell 5.1/operator source checks: 78/78. Final guard/browser regressions: 49/49. Static syntax/pinned dependency checks pass.
- Cloud: 398 passed, 18 explicit skips, zero failures. Hosted CI is not acceptance evidence.
- The earlier complete Windows run retained 1,712 passes, five failures and 164 skips. Missing dependency and timing-fixture failures passed separate corrected checks; three foreground tests remain unqualified behind a Windows Security window. That window was subsequently identified as a Node.js firewall request, not an authentication result. No causal link to every historical failure is asserted.
- The new unsigned NSIS container compiled, but its StageOnly launch failed before a stage directory appeared. Owner state stayed unchanged. A later read-only native GetBinaryTypeW check returned 4551, Application Control policy violation. The original spawn lost its native error number; linking its UNKNOWN to 4551 is an inference. Existing signing authentication/profile readiness remains separate. No policy was weakened or blocked EXE retried.
- MRO native QA verified actual High integrity, protected ACLs and create-only/torn-byte preservation. Its first Scheduler definition omitted the required restart count; read-only validation established a corrected definition. The corrected task was created, then held before Run when registration normalized XML/defaults/SDDL. The owned task and receipts remain for exact reconciliation. Production task and broker readbacks remain unchanged. Scheduler execution/recovery and the positive production cold boundary are not yet qualified.

The exact newer ffcb ProcessHost subsequently passed one MRO capability canary with exit0 and contract 2/atomic job assignment/owner lifetime/working directory. It was not installed. An earlier harness incorrectly assumed 32-bit format and stopped before executing the helper; that red is retained. Independent PE inspection established AMD64/PE32+, and the corrected canary reused the exact staged hash without policy changes.

Two completed CDD AI-test pipes from October 31 were ended with supported EOF after their output and descendants were inspected. Both exits and original output sizes are retained; one remains a historical exit 1. No business command was replayed. CDD then reported zero active resources. See the [EOF receipt](evidence/2026-11-02/fleet-g2-56bbfa3/windows-completed-pipes.json).

## Live cloud restoration

Main's PR85 automatic deployment temporarily removed the still-unmerged fleet routes. The reconciled source 56bbfa3 was staged without moving aliases, then checked with existing owner authentication, all four F5 artifact sizes/full hashes and the unchanged public Windows default. The same tested deployment `dpl_6iR1ZFnWS1gfUj1dHN2VEdtUJ7zd` was promoted once. [Staged proof](evidence/2026-11-02/fleet-g2-56bbfa3/cloud-staged-restoration.json) and [canonical readback](evidence/2026-11-02/fleet-g2-56bbfa3/cloud-canonical-f5-status.json) show F5 sequence 5, automatic renewal and all four devices online at 20:18:56Z. CDD and Linux were converged at F5; Mac and MRO still lacked initial fleet adoption. No new offer was published during restoration. A subsequent 30-minute runtime-error query returned no errors.

## Bounded adversarial review

The held G1 diff scan `7ce3559d-3d8d-421f-affc-cb3a2f7a2059` reviewed 28/28 inventoried production surfaces with explicitly partial coverage. Three source-validated low findings concerned a late Full recheck and challenge guard identity/concurrency. G2 fixes them and its focused regressions pass. A fourth download-retirement hypothesis remained deferred/unproven.

The platform cybersecurity filter stopped both dynamic validation workers before execution. They were not rerouted. Static source evidence and patched ordinary unit/mocked checks do not establish native exploit reproduction, exhaustive coverage or formal post-fix scan clearance. The sealed scan's tool reports 32,784,925 total tokens, including extensive historical cached thread context; this is not incremental cost for this pass.

## Remaining delivery

Complete the exact native Windows transactions and preservation readbacks; publish the same three archives through the existing signed channel; stage/activate or safely defer every compatible device; perform Mac/MRO initial adoption with fresh state/native/process checks; verify actual runtime and supervisor versions on all four devices; align website downloads with the qualified release. Preserve busy/offline pending states, original unknown outcomes, replay fences and recovery. Public publisher signing and independent clean-machine acceptance remain separate from owner-development fleet qualification. There are no customers.
