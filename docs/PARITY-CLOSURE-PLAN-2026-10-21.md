# Personal Commands parity closure

Owner request: establish a plan and close the Mac/Windows gaps identified in the
October 20 comparison. This is private product engineering. Public distribution
remains deferred. Passing source checks do not update installed computers.

## Baseline and preservation

- Product worktree: `PC-Commercial-Foundation-20261019`, branch
  `research/commercial-foundation-20261019`, initial SHA `25921647ce6ce9947b6dade06f2224f77c2e5a69`.
- Freshly fetched `origin/main`: `4686b38ef5df81acb02b63cfb51085fa0567be91`.
  The old primary checkout is behind that ref and must not be used as the baseline.
- Office research: clean separate worktree `PC-RD-S0S1-20261018`, SHA
  `9cb27c65fbee79b90d384b6c1e13b4f802befa18`. Preserve it and its original evidence.
  Its branch is local; the attempted remote lookup did not find a remote branch.
- Both existing computers currently respond in Full mode without an active stop.
  Windows health returns `release: null`; a composed source/native installation
  must not be represented as one attested immutable release.
- Keep all fifty original request IDs/digests and the research acceptance map.
  Nine narrowed observations and 41 NOT_RUN are historical, not blanket acceptance.

## Ordered work and exit evidence

| Track | Work | Required closure evidence |
| --- | --- | --- |
| 1. Version and evidence | Reconcile source, package, cloud, plugin and installed versions; diagnose Windows missing release provenance | Actual health/readback identifies source/native composition, verified file hashes, and explicit unverified legacy state; Full mode unchanged |
| 2. Documents | Integrate reusable format-aware reads and tested Word/XLSX/PDF operations into the authenticated runtime; reuse preserved codecs | Real source documents, independently calculated formulas/pivots, rendered exports, actual reopen/readback, preserved originals, replay/failure controls; native Microsoft claims require its actual backend |
| 3. Windows | Reproduce the entire Windows suite and fix portable defects; classify genuine Mac-only checks honestly; qualify exact window/Unicode/file/process behavior | Fresh complete results with no hidden failures, physical Windows outcomes, native executor/signing limits stated, mixed-target and stale-target refusals |
| 4. Recovery | Exercise connection loss, worker restart, delayed/lost results and cloud recovery on disposable routes | Stable device IDs, eventual reconnect, actual receipts and no duplicate effects; physical lid/reboot/cellular acceptance recorded separately |
| 5. Setup and updates | Complete private onboarding, dependency detection, stable service handoff, diagnostics and rollback on both systems | Actual fresh owned installation, upgrade, injected failure and rollback; existing live identity/permissions retained; no claim of public signing/auto-update without proof |
| 6. Whole outcomes | Run varied complete requests through installed capabilities and independent target observers; compare against available reference tools | Retained failures and first-attempt/completion counts, task-specific output checks, cleanup, varied workloads and a realistic soak; tool counts are not the metric |
| Branding follow-up | Retain current support escalation and intermittent correct-logo observation | Platform-supported in-place correction and actual persistent display; do not gate unrelated engineering on support |

## Engineering protocol

For each slice: read current primary documentation, challenge the proposal,
reproduce a real defect or unsupported operation, make the narrow correction,
challenge actual code and final artifacts, add regressions, rerun affected checks,
then verify the full requested outcome. Retain original red evidence. Do not
change expected answers to accommodate incorrect output.

Existing AgentRuntime, tool registry, policy, resource coordination, idempotency
and durable publication remain the foundation. No workflow framework, extra
authentication ceremony or permission expansion is part of this plan.

Owned isolated fixtures may be created/transformed/removed without repeated
owner prompts. No real messages, purchases, business-data changes, main merge or
public deployment. Prepare concrete rollback-protected private releases before
any installed-service transition. Physical authentication, actual lid/reboot
conditions and unavailable paid/vendor backends remain explicit dependencies.

## Initial design challenge

1. Merely populating Windows `release` from an overlay JSON would falsely claim
   an immutable single release and could alter Full-mode selection. Keep
   diagnostic composition separate from the existing consent-bearing release.
   Verify actual source/native hashes where metadata supports it; legacy metadata
   must remain explicitly unverified.
2. A new high-level handler calling its own runtime while holding the same
   coordinator locks could deadlock. Integrate codecs through existing process
   ownership/publication primitives without a second runtime or nested lock cycle.
3. Converting every workbook through a codec can destroy unsupported features.
   Declare supported preservation profiles and independently inspect saved output.
4. A cached success is insufficient after an artifact disappears or changes.
   Reconcile actual targets before repeat publication; never blindly retry effects.
5. Removing platform failures from the suite is not a fix. Use explicit native
   requirements and retain separate portable and physical results.

## Status

The first source engineering checkpoint is implemented. Mac 609/624 and
Windows baseline 554/622 passed with their platform skips and zero final failures; cloud
63/72 passed with nine hosted-test skips. The final recovery adapter has two
additional fresh Windows checks; the report separates that delta from the full
Windows baseline. Actual document and browser outcomes,
original failures and remaining gaps are in the
[execution report](PARITY-CLOSURE-EXECUTION-2026-10-21.md).

The subsequent owner-authorized [private installation](PRIVATE-INSTALL-2026-10-21.md)
is now applied and verified on both existing computers at implementation SHA
`17f9cbd46162a5fac3127a1c4778eaae8f2e9748`. Native Word/Excel and LibreOffice
outcomes, stable dependencies, update handoff, rollback and cleanup were executed.
Final suites: Mac 641/656, Windows 580/649, cloud 63/72, with explicit skips and
zero failures. This closes the listed installation/document slices, not whole
tracks or full parity. Owner-deferred physical G2, signing/fresh public delivery,
broader Office/all-fifty qualification and a realistic soak remain. Existing
permissions and public deferral remain.
