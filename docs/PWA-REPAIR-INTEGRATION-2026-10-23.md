# PWA and runtime repair integration — October 23, 2026

## Source and concurrent merge ownership

The owner authorized adding the newer runtime repairs while another session
handles the PWA-to-main merge. This integration uses an independent worktree
and branch; the other session retains ownership of the existing PWA branch
and PR #9. No installed runtime, release download, cloud deployment, plugin,
permission or live owner control is changed by this source integration.

- PWA parent: `583207edd5abdea534c7fca063c34e66019ffb56`,
  `feat/standalone-pwa-20261023`.
- Repair parent: `9b8ccb6dbfb86b1f4c59a49fb38718321b3840d4`,
  `fix/chat-scope-findings-20261022`.
- Common ancestor: `088757398554b25fe7c13ca42617d5d6bedf1db6`.
- Integration branch: `fix/pwa-runtime-repair-integration-20261023`.

The seven repair commits are preserved as ancestry, rather than copied into
newly invented implementations. Runtime code merges without conflicts. Three
documentation conflicts require reconciliation: browser installation history,
roadmap metadata and the scope register. PWA assets, web forms and setup release
metadata remain unchanged.

## Scope collision and evidence preservation

Both parallel branches allocated `SCOPE-036`. The integrated register retains
the existing PWA `SCOPE-036` and usability `SCOPE-037`. The repair record becomes
`SCOPE-038` with its original ID and branch recorded explicitly. The roadmap's
`openGapsContinuation` carries the same mapping. Original reports and evidence
are retained unchanged; their historical IDs and test counts are not relabeled
as newly executed integration acceptance.

Historical browser `a89d734` installation evidence is retained alongside the
later installed `f6ed05c` repair report. The original open gates and all-fifty
research denominator remain unchanged. No fresh installed acceptance is inferred
from a source merge.

## Integration verification

The first complete agent run has 930 tests: 898 passed, one failed, 31 skipped.
The failing owner-trust build-consistency test found the fresh worktree lacked
the ignored Mac Control app. The existing build script compiled and ad-hoc
signed the app locally; it was not launched or installed. The affected test
file then passed. A fresh complete repeat will be recorded before this handoff
is marked ready.

The complete cloud run has 113 tests: 104 passed, zero failed, nine hosted-live
opt-in skips. It includes actual owned local PostgreSQL and authenticated runtime
effects, lost-response reconciliation and exact-device readback. All four logged
cloud fixture paths were independently checked absent after teardown.

Source checking passes for 383 JS modules with pinned dependencies. Roadmap
checking preserves 61 workstreams, eight gates, 1,169 original fragments and 151
MCP tools. Web asset-cohort checking passes. Independent preservation checks
compare the PWA asset tree to its parent, repaired runtime
files to their repair parent, and retained evidence bytes to their original
Git objects. Tests use isolated state and never the live emergency-stop marker.

## Adversarial integration review

- Concurrent target-branch mutation: use a separate topic branch and a reviewable
  PR; recheck PR #9 and the remote heads before publishing the handoff. No target
  branch reset or force-push is part of this operation.
- Scope collision: preserve both original records and explicitly map only the
  incoming active register reference, without editing frozen reports/evidence.
- Accidental source rollback: compare all 22 incoming runtime/test files against
  their repair-parent Git objects. Compare 236 PWA assets and retained web
  evidence files against the PWA parent; all match exactly.
- Lost evidence: compare the five retained repair report/evidence files to the
  original Git objects. All match exactly. Original failures remain original
  failures, rather than being rewritten as successful integration checks.
- Observer resource failure: the first preservation probe attempted to buffer a
  PNG through git-show stdout and reached the child-process output bound
  (`ENOBUFS`). The corrected observer compares actual-file Git blob IDs without
  buffering binary payloads through stdout. Its green result and the original
  failure are retained separately. This was an observer defect, not a product
  regression.
- Unsupported native/installed claims: three unchanged native Mac helpers are
  reused only after source and binary consistency checks. The Mac Control app
  is newly compiled and verified locally to supply the missing test prerequisite.
  No Windows whole-suite run or installed-agent acceptance is claimed for this
  integration. Historical Windows qualification is retained.

## Handoff rule

While PR #9 is open, the repair integration can be reviewed against its PWA
branch. If #9 merges first, prepare the follow-up against the freshly verified
main and inspect the resulting diff; a squash merge may require cherry-picking
the narrow repair changes rather than blindly merging old history. One session
owns each target-branch merge. Recheck the remote head immediately before
publishing or applying the handoff. Never force-push or reset another session's
branch.

## Remaining installation work

This integration does not update the older Windows setup archive, consolidate
the legacy enrollment entry point, publish a signed installer, or qualify a
fresh Windows 10/Mac installation. Those remain the next installation slice.
