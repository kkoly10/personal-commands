# Foundation repair checkpoint — October 15, 2026

## Status

**Substantial integrated repair batch implemented and locally verified; the complete repair program and Windows native application are NOT finished. Not installed.**

Branch: `foundation-repair-cross-platform-20261015`, based on architecture review `59c17cd`. The worktree combines the retained Mac capabilities, owner-policy source and multi-client lifecycle repairs. The installed Personal Commands service remains healthy in Developer mode. No live Full activation, remote push, production cloud mutation or actual outbound email was performed by this checkpoint.

The previous reviews are historical baselines. This checkpoint is evidence of implementation progress, not a retroactive claim that the baseline defects never existed.

## Fresh verification

The entire current test suite was rerun on the Mac: **240 tests passed, zero failed, skipped or cancelled; no test files excluded**. Coordination, task/privacy lifecycle and the seven original repair regressions were then repeated eight times; all eight runs passed. Syntax/native-build-consistency and pinned-dependency checks passed across 123 JavaScript modules. Roadmap integrity also passed.

Sources:

- `docs/evidence/2026-10-15/foundation-repair/resume-full-suite.json`
- `docs/evidence/2026-10-15/foundation-repair/resume-repeated-adversarial-checks.json`
- `agent/tests/foundation-repairs.test.mjs`
- `agent/tests/cross-platform-foundation.test.mjs`
- `agent/tests/task-privacy-lifecycle.test.mjs`
- `agent/tests/owner-target-repair.test.mjs`

Earlier failed integration runs are preserved. A prior timing failure in a test's expected rejection handling is not hidden by deleting its evidence. The current test attaches expected rejection handling promptly and passed the repeated runs.

These are local automated tests. Native UI actions, provider identity and destructive cloud effects are mocked where appropriate; real temporary filesystem/process tests are identified by their fixtures. Simulated Windows paths and providers are NOT execution on Windows. Test counts are not a real-task success rate.

## Implemented and tested in this batch

| Area | Local evidence and scope | Remaining boundary |
| --- | --- | --- |
| Private Human lifecycle, F08/F09 | Persistent remote privacy latch; privacy checked at result delivery; expiry, local marker, runtime restart and replay-cache regressions pass | Installed service restart/reboot, native input commit-time behavior and every adapter still require live acceptance |
| Shared validation, AF-02 | Runtime applies registry schemas rather than relying solely on MCP validation | Real human/PWA and authenticated transport integration still required |
| Runtime ownership, AF-01 | Second authority for the same state/authority key is refused; lock held while tracked work drains | One full production proxy/daemon topology and device identity across alternative state roots not yet certified |
| Foreground operations, F06/F07 | App focus conflicts with typing; explicit multi-step runTask holds resource ownership | Unbundled model calls are not magically one atomic task; real clients need task protocol integration |
| Long-running processes, F11 | Started processes retain workspace ownership; other clients cannot terminate owned processes | General subprocess escape, asynchronous download lifetimes and Windows process-tree management need further work |
| Durable task metadata, F12/F13 | Task fingerprints/completion metadata persisted; corrupt and uncertain idempotency history fail closed rather than trigger duplicate effects | Scheduler, safe automatic resumption, reconciliation UI and durable external-provider receipts remain incomplete |
| Authenticated actor path, F10 | Trusted verifier can create a human context that works in Private Human; AI stays denied; forged client fields grant no authority | No finished PWA or real per-provider client authentication service yet |
| Canonical command/target policy, F01/F03 | POSIX/Windows executable spellings classified consistently; registered Git target accepted; changed remote and routing overrides rejected | Native activation and usable exceptional-approval endpoints remain incomplete; cloud acceptance not rerun |
| Recipient and standing-rule correctness, F02/F05 | TO/CC/BCC accounted for; standing block precedes ordinary read permission | Task budgets, credential/payload binding and all provider forms still need wider coverage |
| Secret output and false positives, F15/F16 | Shared output/error redaction for known synthetic secret forms; ordinary inbox permitted while vault stays blocked | Not a universal secret-disclosure guarantee against arbitrary data or owner-authorized code; screenshot/native credential review remains necessary |
| Approval restoration, F14 | Restoring only an approved file cannot reset independently recorded consumption | Restoring all local state or hostile same-account code remains outside proven anti-rollback guarantees |
| Session protocol, AF-03 | Explicit wire serializer and validator match the versioned schema without returning credentials | Full viewer/input/media transport still unbuilt |

The immutable original F01–F16 record stays available. Local repair progress and limitations are attached separately; nothing is marked as an installed or commercial guarantee merely because a regression passes.

## Windows: reusable shared core, unfinished native product

The design is now platform-aware. Shared logic selects Windows/POSIX path rules, normalizes `.exe`/`.cmd` identities, chooses a Windows PowerShell invocation rather than macOS zsh, and reports missing native capability providers instead of attempting macOS automation on Windows. Tests cover drive letters, case, UNC shares, sibling paths, reserved device names, alternate data-stream syntax and mock native-provider contracts.

`.github/workflows/windows-core.yml` defines a native Windows shared-core CI job. **That job has not been pushed or run in this checkpoint.** No Windows-host test result is claimed.

A complete Windows edition still needs:

- Desktop semantics through a Windows native UI provider.
- Screen capture and input implementations, with explicit control/stop boundaries.
- Windows owner authentication and protected credential storage instead of the Mac-only helper.
- Process-tree lifetime management and privilege/secure-desktop handoff handling.
- Windows installation, startup, upgrade/rollback and real reboot recovery.
- Actual Windows full-stack benchmark results, including CLI executable/script handling.

Official platform references checked for feasibility: Microsoft UI Automation (https://learn.microsoft.com/en-us/windows/win32/winauto/entry-uiauto-win32), Windows screen capture (https://learn.microsoft.com/en-us/windows/apps/develop/media-authoring-processing/screen-capture), and Windows Hello (https://learn.microsoft.com/en-us/windows/apps/develop/security/windows-hello). These support implementation directions; none means the corresponding Personal Commands provider is already implemented. Mac applications such as Mail.app and Keychain are not cross-platform providers.

The future browser/PWA client and the installed Windows host agent are different deliverables. Neither a documented PWA nor a browser on Windows proves the Windows computer itself can be automated.

## Still blocking overall completion

1. Legitimate native owner enrollment/revocation and persistence must be exercised on the installed candidate with rollback/recovery, not simulated authentication.
2. Real transport-derived ChatGPT/Claude/human identities, exceptions requiring approval and task ownership must be connected end to end.
3. Durable scheduling/reconciliation and asynchronous effect ownership are not a completed unattended automation service.
4. Original Vercel/Supabase/GitHub disposable cloud tests and the flagship workflow remain incomplete under this profile.
5. Windows native providers and on-Windows CI/manual acceptance remain outstanding.
6. Guarded commercial execution, independently anchored helper/signing identity and hard anti-rollback remain deferred, not silently claimed solved by local policy files.

## Product direction remains unchanged

One personal computing service, multiple authenticated clients, AI-optional routines, persistent owner-selected Full with no mandatory timeout, and minimal unnecessary prompts. Correctness mechanisms such as context validation, locks, privacy latching and durable receipts should run automatically. Commercial administration and containment are later work, not prerequisites imposed on routine personal development.

No production release or capability-wide 100% claim is justified yet. This is a tested local implementation checkpoint with explicit remaining gates.
