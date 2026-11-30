# Personal Commands — Short-Term Development Order

**Owner-approved simplification, November 28, 2026.** This replaces the earlier ten-milestone dependency chain while preserving the [Grand Vision](GRAND-VISION.md), original requirements and [dated evidence](GRAND-VISION-HANDOFF-2026-11-28.md). The owner explicitly asked us to reduce unnecessary development and testing. Long-term possibilities are not automatic prerequisites for the next useful result.

## Next action

**Finish the concrete owner-fleet lifecycle repair, beginning with a short check of the target, current source and recovery access.** Use the existing handoff; refresh only facts that affect this repair. Verify whether the home desktop still needs supervised fleet adoption and whether the recorded native task-registration issue remains. Reproduce the current defect before changing it. Do not repeat the whole reconnaissance or require resolution of every historical unknown.

**November 30 remediation order:** The owner approved consolidating the 33 audit findings by five underlying failure domains. Follow [the architecture remediation order](ARCHITECTURE-REMEDIATION-2026-11-30.md); correct core lifecycle/failure isolation first, then durable state, bounded resources/control, and credential lifecycle. Evidence of the corrected behavior and installed release remains mandatory; do not introduce 33 bespoke repair paths.

**November 29 product-first correction:** the actual GK reboot incident and [architecture availability audit](ARCHITECTURE-AVAILABILITY-AUDIT-2026-11-29.md) supersede treating repeated operator cold repair as an acceptable lifecycle outcome. Resolve the shared startup/restart design first, without requiring old unrelated operations to become successful or replayable. Isolate optional reporting/update/retired transport failure; verify the installed native restart and independent command paths. Apply the [revised ADP](SERIAL-ADVERSARIAL-REVIEW-PROTOCOL.md#product-first-adp--owner-correction-november-29-2026). Lower-priority capability expansion must not be represented as completion of reliability.

Keep independent AI/backend work moving on an available qualified target while the fleet repair proceeds. Offline or busy devices retain explicit pending rollout status; their unavailability is not a reason to block unrelated development.

## Three immediate outcomes

### 1. Make the existing owner setup dependable

Reuse the installed broker, Mesh roles, owner controls, journals and signed update process. Correct the demonstrated lifecycle/adoption defect, improve the relevant error reporting, and prove a usable authenticated recovery method before a change that could strand the target.

A narrow result-delivery investigation belongs here when needed: reuse existing request IDs, fingerprints, journals and receipts; determine what happens to a completed result after a lost acknowledgment; repair the missing path without re-executing the action. Existing source already implements substantial durability and replay protection. A new database or general job system requires evidence that the existing mechanisms are insufficient.

**Done:** the repaired behavior and its relevant restart/handoff/rollback paths work on applicable native targets. Publish through the qualified shared fleet channel and read back intended installations. Preserve newer platform repairs. Deferred devices remain pending until actual acceptance; source merge and publication alone do not complete rollout.

Start with the [cold adoption design](WINDOWS-COLD-FLEET-ADOPTION-2026-11-15.md), [coordinator runbook](WINDOWS-COLD-COORDINATOR-RUNBOOK-2026-11-15.md), [dictionary repair](GK-COLD-READINESS-DICTIONARY-2026-11-27.md) and [publishing contract](SHARED-FLEET-RELEASE-PUBLISHING.md) only where they affect the current defect.

### 2. Complete one real AI Technician job

Use one model configuration, the existing Kocre organization/ticket records, Personal Commands' current tool schemas, and one supported runbook. The first complete loop is:

> Real ticket/event → verified organization/device/service context → fresh observations → model/runbook decision → authorized Personal Commands action → independent outcome check → ticket result or escalation.

The minimum dependencies are a usable qualified target, safe handling of the actions used, one working model integration, and verified service context. Automatic multi-provider failover, a second model backend, full fleet convergence, every old benchmark and a complete site/cloud-workload hierarchy are not prerequisites.

Use the historical local Qwen 4B read-only experiment as a candidate starting point; reproduce the needed behavior before relying on it. Preserve the relevant script, model/backend configuration and results. Other model experiments can remain archived. A thin adapter validates arguments, uses exact identity and stable operation IDs, and returns observations. Logical roles can be functions in one worker. No separate agent framework or model router is required.

Kocre's application is `kkoly10/IT-Support-E-commerce`. Reuse and verify its actual records instead of rebuilding the tenant model. Keep device ownership and service permission deterministic. A first workflow may cover one device/runbook while still supporting the single intended full autonomous service loop under human supervision. Give each remediation condition one execution owner; local agents, Kocre workflows and scheduled automation must not independently apply the same fix.

**Done:** one real hosted workflow completes, including independently observed remediation and ticket writeback, and the relevant duplicate/interruption/wrong-target/failed-verification cases behave correctly. A controlled service-recovery fixture is a possible first runbook after its native action is qualified. Component simulations help development but do not establish live integration. Production operation must not require ChatGPT, a portal tab or a personal development computer as its permanent host.

### 3. Qualify the first commercial offering

Public Personal Commands and Kocre AI MSP have separate release decisions. Personal Commands does not need to wait for Kocre's complete technician. Kocre additionally needs its verified service loop and service operations.

Qualify the capabilities and scale actually offered: ownership and tenant isolation, enrollment/revocation, appropriate installer/update trust, data handling, meaningful recovery, support, and operating cost. Preserve explicit limits. Larger fleets, additional runbooks and stronger availability commitments receive further qualification when they become part of the offer.

**Done:** the specific offering has real acceptance evidence, an operational owner, a recovery/support procedure and measured economics. No test-count quota, second cloud provider, every-model comparison or speculative scale target is a launch condition by itself.

## Disposition of the original milestone IDs

These IDs remain useful for historical references; they no longer form a ten-step mandatory chain. No runtime milestone is marked completed by this planning correction.

| Prior ID | Current treatment | Stopping point or trigger |
| --- | --- | --- |
| R0 — baseline | Short preflight within the next repair. | Exact target, relevant source/change and recovery method are known. |
| R1 — native lifecycle/fleet | Keep the concrete repair and signed owner-fleet delivery. | Affected behavior is verified; pending devices remain honestly pending. |
| R2 — durability | Reuse existing contracts and fix a reproduced delivery/reconciliation gap. | Relevant lost-reply/restart case reconciles without blind duplicate effects. Broader storage/scheduling work needs its own demonstrated requirement. |
| R3 — alternate transport | Defer automatic multi-provider architecture. Prove an existing recovery route now. | Reopen for measured availability/network limitations or an explicit service commitment. It is not a default public-release prerequisite. |
| R4 — diagnostics/fault tests | Include useful status and change-specific checks in each delivery. | Relevant failures are understandable and recoverable; scale tests follow an actual capacity requirement. |
| A0 — local AI evidence | Preserve and reproduce one suitable configuration. | Another developer can reproduce the needed task outcome; not every downloaded model must be qualified. |
| A1 — model adapter | Thin integration for one backend using existing tool contracts. | Selected model calls the supported tools and consumes real results. A second backend is optional. |
| M0 — service context | Bind the first real ticket to permitted organization/device/service records. | Correct context succeeds; unauthorized or mismatched context is rejected outside the model. Full future hierarchy is not required first. |
| M1 — full service loop | Bring forward as outcome 2, alongside independent fleet repairs. | Real action, independent verification and ticket writeback, including relevant failure handling. |
| M2 — commercial review | Qualify the offered scope, separately for PC and Kocre. | Offered capabilities and actual capacity have evidence and support. No automatic dependency on R3. |

Program references PC-REL-001, PC-AI-001 and PC-MSP-001 remain organizational labels. SCOPE-083 records the original synthesis; SCOPE-084 records this owner-approved simplification. Original feature IDs and closure evidence remain intact.

## Testing proportional to the change

Use the owner's complete ADP: **Understand → Challenge → Research → Challenge → Plan → Challenge → Implement → Challenge → Test → Challenge → Correct → Retest → Release review.** Scale the effort in each step to the change. Challenge unnecessary work as well as defects.

Before adding or repeating a test, name the failure, contract or offered behavior it protects. Reuse an existing check when it already covers that risk. Prefer observable outcomes to exact wording or implementation-shaped assertions. Useful existing tests are retained; simplifying the plan is not permission to delete coverage indiscriminately.

| Change | Sufficient initial verification | Expand when |
| --- | --- | --- |
| Documentation or wording | Review content/links and run required documentary integrity checks. No new runtime suite. | The edit changes a runtime contract or hides a real requirement. |
| Small pure function or mapping | Existing relevant checks and a focused case for the changed behavior. | Shared consumers or meaningful edge cases are affected. |
| One native lifecycle correction | Reproduce the defect; verify the fix and affected handoff/recovery/control paths on the applicable OS. | Shared runtime or another platform is affected, or release gates require it. |
| Identity, privilege, journal or replay change | Relevant regression suite, meaningful negative/fault cases and applicable native acceptance. | Changed boundaries, state migration or contrary evidence widen the risk. |
| Model prompt, adapter or runbook | Saved representative task cases, valid/invalid tool behavior and actual outcome verification where effects occur. | New tasks, observed regressions or output variability require additional cases/trials. |
| Installed release | Existing required release checks, an appropriate initial device, then verified delivery to intended compatible devices. | Platform differences or observed faults require broader checks. |
| Scale or automatic failover | Workload-specific capacity/fault evidence. | The scale/availability feature is actually proposed for release or a measured limitation requires it. |

Stop when the intended outcome, relevant regressions and required gates are satisfied. Further testing needs a concrete remaining risk, new contradictory evidence or an applicable release requirement. No arbitrary number of tests, benchmark tasks or repeated review rounds is a success metric. A small diagnostic sample is not a reliability percentage or proof of commercial safety.

Run applicable tests locally on Windows/Mac as required by repository policy; do not depend on hosted GitHub CI. Preserve required native and release checks. This refinement replaces blanket whole-suite testing for every small code change; broad suites remain appropriate for broad changes and relevant release candidates. Run `node agent/scripts/check-roadmap.mjs` before committing roadmap changes, and follow the standing repository requirement before other commits.

For every patch, record only what helps continuation: the intended effect, changed source, meaningful checks/results, real remaining uncertainty, installed/publication state when relevant, and the next action. Read deeper historical material when it affects the work, not as an automatic full-history exercise.

## Frontier-model comparison without another platform

The development assistant can already help inspect local-model outputs, propose an independent answer to a saved case and explain divergences. That is useful qualitative feedback. It is not a controlled measurement of an API model, and the assistant's output is not ground truth.

Start with a few representative saved tasks that expose an actual uncertainty. Give the local model and the reference the same disclosed problem, tool schema and recorded observations. Compare target/tool choice, evidence use, verified outcome, unsupported claims and unnecessary calls. Have the reference produce its answer before seeing the local answer where practical. A chat comparison has uncontrolled history/system/tool context and is labeled qualitative.

Replay of recorded tool results tests decisions and interpretation. It does not measure live tool use, latency or end-to-end reliability. For live comparisons use resettable equivalent environments and independent outcome checks; do not send two models to perform the same real mutation merely to compare them.

Only if these comparisons reveal a decision worth automating, add one optional frontier API backend behind the existing adapter. Select an actually available model when the experiment is run; record its exact identifier/version and the run settings. Match the task, visible instructions, tool contracts, observations or initial environment, retry/turn/token limits and grading. Distinguish a comparison of model decisions from a comparison of complete agent systems. The current chat cannot be assumed to reproduce a named API model or its hidden configuration.

No model router, automatic fallback, mandatory second backend or purchased service is implied by this plan. Human judgment and deterministic outcome checks remain necessary when comparing two fallible models.

## Next-agent handoff

Read this current plan and the relevant evidence for the selected repair. Check the target and source, finish the smallest demonstrated defect, then advance the real technician workflow in parallel where independent. Preserve owner Full Control, Stop/privacy/revocation, actual OS/provider authority, protected identities, stable operation IDs and independent verification. Do not resurrect the superseded dependency chain from the historical handoff.

External product-development research and the lessons selected for this project are recorded in [Product Development Lessons](PRODUCT-DEVELOPMENT-LESSONS-2026-11-28.md). These are references and design choices, not additional compulsory milestones.
