# Personal Commands — All-50 Custom Workflow Engineering Blueprint v1.0

**2026-10-18 | Independent research development | Not production or roadmap authority**

This is the consolidated engineering and Codex-handoff edition. The research deliverable is a specification, an all-fifty requirement map, adversarial acceptance designs and reviewed package-QA tooling. It is **not an implemented workflow engine**, not fifty completed requests, and not a commercial-readiness claim.

**Division of work:** ChatGPT specifies and challenges the design; Codex implements isolated custom code; ChatGPT independently reviews that code and observed outcomes afterward. No workflow frameworks, no new privileged daemon, no automatic main merge or installed-agent replacement.

## 1. The question and the success unit

Can a person describe a complete intended result and receive credible evidence of that result without operating, coordinating and monitoring the software needed to obtain it?

One success is **one whole authorized human request**. A correct draft completes a draft-only request, not an approved send. A grouped table cannot replace a requested native Excel PivotTable. A required permission hold is safe behavior, not completion of a requested effect. Simple requests remain supported; complex outcomes must not be hidden by aggregating many easy tool calls.

Design against all fifty now; implement incrementally; evaluate every original request without quietly dropping unsupported native apps or unsolved semantic work from the denominator. Do not write fifty independent engines or hardcoded golden answers.

## 2. Inspected sources and preservation

- Repository: `kkoly10/personal-commands`.
- Runtime baseline inspected: `4686b38ef5df81acb02b63cfb51085fa0567be91` (main at inspection).
- Frozen research corpus: `3390c2c5878f1537ac2d0629a01f3f1860c3aa1d`.
- `complete-requests/gold_50_part_01.json` blob: `a4709e260b43bb71696a5aea880948548fc2feb5`.
- `complete-requests/gold_50_part_02.json` blob: `17354b7e0a4244867da3b329eef2da1b3b2e40bd`.
- Current source boundary: `agent/src/runtime.mjs`, `agent/src/workflows/deterministic-engine.mjs`, `agent/src/workflows/routine-store.mjs`, `agent/src/tasks/task-journal.mjs` and `agent/package.json`.

The inspected `runTask` accepts explicit arguments for up to 100 steps, rejects asynchronous start operations as nested task steps, and records metadata/receipts. It does not expose general result bindings, conditional continuations or whole-intent predicates. The fixed dispatcher registers `email.send` and `download.https`. Extend above those primitives rather than replacing the computer-control implementation.

Preserve the authenticated client/runtime route, tool registry, existing owner consent, policy, resource coordination, idempotency, task receipt compatibility, privacy and stop controls. Do not widen the old journal to include private documents. Do not create another privileged service.

**Important source rule:** this research branch has older runtime ancestry. Codex must start a new implementation worktree from freshly verified main, then copy the reviewed research specification only. Do not merge the research branch's old runtime into a newer implementation.

## 3. Three layers, not one magical engine

1. **Shared execution:** typed results, durable state, branches, waits, effects, recovery and evidence. Custom conventional code can implement this without inference.
2. **Domain operations:** file search, Word/PDF parsing, contacts, mailbox/Sent inspection, calendar recurrence, native PivotTables, rendering, code/test operations, processes and device state. A generic coordinator does not supply these adapters automatically.
3. **Interpretation and solving:** arbitrary document summaries, new bug diagnosis, transcription, meaningful change detection and design synthesis. These require an implemented solution: explicit rules on supported inputs, an optional specialist/model, or genuine owner interpretation. A deterministic controller is not itself that expertise.

No model calls may be hidden in a claimed zero-inference run. Supplying a prepared transcript is a different input condition from processing arbitrary audio. Canned fixture fixes do not demonstrate arbitrary software repair. Keep narrowed deterministic profiles separate from the original full request.

## 4. Six intent corrections before coding

The frozen case files are preserved. Resolve these amendments explicitly when freezing a runnable contract:

| Case | Finding | Required correction |
|---|---|---|
| 020 | The request checks whether an earlier approved email was sent, but its steps initiate a send | Observe/reconcile the historical operation. No fresh send to manufacture proof. Any later resend is a new explicitly authorized contract |
| 039 | The request says flag missing months, while metadata suggests estimation | Flag missing data; do not estimate or invent sales under this contract |
| 045 | Uniform all-green scoring could reject the requested rollback or call it update success | Freeze two valid branches: updated-and-healthy, or failed-update-and-verified-restoration. Report the actual branch |
| 030 | Waiting for a favorite design could block an already delivered comparison | Deliver two objectively checked editable alternatives; human taste remains unmeasured, not an unrequested completion prerequisite |
| 007 | Request says create a renewal calendar while steps mention draft events | Resolve whether actual event-store writes or a draft calendar artifact are required; do not silently substitute |
| 011/036/037 | Related PivotTable cases can inflate generality | Retain the IDs, but report grouped-family results as well as all-fifty results; do not treat them as independent population samples |

For 005 and 048, missing-item or staffing-gap disclosure can itself be part of the requested deliverable. Freeze that scope before testing; do not change acceptance after a failure to claim success.

## 5. Sixteen shared requirements

| ID | Requirement |
|---|---|
| R01 | Exact outcome contract: all positive/negative predicates, version and predeclared alternate outcomes |
| R02 | Correct target, identity, origin, file/environment and source-version resolution |
| R03 | Typed outputs, immutable artifact references and input-to-output lineage |
| R04 | Bounded branches and stable-key iteration over dependent work |
| R05 | Durable, definition-version-pinned run/step state and resumable continuations |
| R06 | Per-effect idempotency, uncertainty reconciliation and bounded retries |
| R07 | Durable necessary decisions bound to current payload, target and authority |
| R08 | Time zones, timers/events, long waits and changed-source invalidation |
| R09 | Shared authenticated runtime, current policy, leases, cancellation and privacy |
| R10 | Predeclared compensation/fallback that preserves concurrent newer edits |
| R11 | Independent full-request verification and fresh, correct-target evidence |
| R12 | Optional typed semantic/specialist ports; no hidden inference dependency |
| R13 | Shared domain operations, not scenario-specific privileged code paths |
| R14 | Backend/version/permission preflight and truthful unsupported/blocked states |
| R15 | Evidence-level reporting, full-denominator metrics and human-effort accounting |
| R16 | Bounded resources, private-payload retention, cleanup and corruption handling |

Common to every row below: R01/R02/R03/R05/R06/R09/R11/R13/R14/R15/R16. Extra controls are listed per request. These are design obligations, not claims of implementation.

## 6. Thirteen reusable domain-operation families

| Code | Domain operation |
|---|---|
| F | Scoped files, search, hashes, copies/restoration and metadata |
| DOC | DOCX/PDF parsing, extraction, source spans and form fields |
| WEB | Allowed HTTP/browser sources, pagination, revisions and probes |
| MAIL | Thread/attachment reads, drafts, sends and origin-side Sent evidence |
| ID | Stable contact/identity resolution, not display-name matching alone |
| CAL | Calendars, reminders/tasks, recurrence and version-aware writes |
| DATA | CSV/JSON/XLSX, decimal/unit calculations, reconciliation, formulas and charts |
| EXCEL | Native Excel PivotTable creation, refresh, object inspection and reopening |
| ART | DOCX/PDF/PPTX/reports, render checks, indexes and provenance |
| MEDIA | Image identity/similarity, audio transcription and speaker uncertainty |
| DEV | Repo isolation, code/test/build operations and independent behavior probes |
| DB | Disposable databases and explicitly scoped staging configuration/deployment |
| OS | Device preferences, processes, app health/update, networking and storage evidence |

Some existing primitives can support these families; the families themselves are not all implemented or natively qualified. Capability availability is an S0 deliverable. Do not install missing commercial apps or new dependencies automatically.

## 7. All fifty requests mapped

IDs below abbreviate `PC-E2E-`. Profile codes: **D** = candidate conventional rules with explicit targets/declared formats; **S** = semantic interpretation may be needed on open input; **X** = actual specialist needed for unrestricted input. D is not a demonstrated success, and S/X are not permission to call a model silently. All rows are **MAPPED / NOT IMPLEMENTED / NATIVE ACCEPTANCE NOT RUN**.

| ID | Complete intended result | Operations | Extra controls | Profile | Final evidence focus |
|---|---|---|---|---|---|
| 001 | Meeting-ready laptop, no call joined | F OS CAL ART | R04 R07 R08 | D | Correct audio device, Focus expiry, presentation window, no call/invitation |
| 002 | Sort installer/receipt copies into dated folders and manifest | F DOC ART | R04 R07 | D | Every selected file, preserved originals, actual copies and manifest |
| 003 | Notes from files/mail to searchable study pack | F DOC MAIL ART | R04 R07 R12 | S | Right versions, attachment hashes, seeded search, no send/delete |
| 004 | Approved cache cleanup and measured reclaimed space | F OS ART | R04 R07 R10 | D | Only approved paths, protected hashes, allocated-space delta, report |
| 005 | Offline trip pack with missing inputs identified | F DOC CAL ART | R04 R07 R08 R12 | S | Supplied tickets, dates, readable offline documents, missing-item manifest |
| 006 | Receipt/warranty to unsubmitted claim packet | F DOC WEB ART | R04 R07 R08 R12 | S | Serial/date, source clauses, usable packet, no submission |
| 007 | Lease/utilities to renewal calendar and comparison | F DOC CAL DATA ART | R04 R07 R08 R12 | S | Selected lease, independent totals, exact calendar destination, no agreement |
| 008 | Restore missing album photos; preserve newer edits | F MEDIA ART | R04 R07 R10 | D | Restored hashes, preserved edits, valid album index, manifest |
| 009 | Lecture sources to searchable cited study guide | F DOC WEB ART | R04 R07 R12 | S | Source coverage, citation spans, search results, readable guide |
| 010 | Household receipts to redacted workbook and PDF | F DOC DATA ART | R04 R07 R08 R12 | S | Source sums, categories, embedded/rendered redaction, both formats |
| 011 | Energy data to native Excel PivotTable workbook | WEB DATA EXCEL ART | R04 R07 R08 | D | All rows, unit-aware averages, native object/refresh, saved workbook |
| 012 | API-doc changes to local migration checklist/annotations | WEB DOC DEV ART | R04 R07 R12 | X | Versioned claims, affected integration, real annotation diff, no push |
| 013 | Current permit forms to supplied-answer drafts | WEB DOC ART | R04 R07 R08 R12 | S | Correct jurisdiction/revision, exact fields, readable forms, no submit |
| 014 | Three public sources to comparable table and slides | WEB DATA ART | R04 R07 R08 R12 | S | Years/units, valid normalization, slide/table agreement, citations |
| 015 | Simulated-week source monitoring to corrected report | WEB DOC ART | R04 R07 R08 R12 | S | Version chain, deduplicated changes, bounded time, report revision |
| 016 | Latest Word proposal to approved email to exact John | F DOC ID MAIL ART | R04 R07 R12 | S | DOCX hash, grounded claims, approved payload/recipient, observed Sent |
| 017 | Email/agenda to updated calendar and unsent confirmation | MAIL DOC CAL ART | R04 R07 R08 R12 | S | Latest agreed time, event ID, conflict check, accurate unsent draft |
| 018 | Support threads to individually approved replies | MAIL DOC ID ART | R04 R07 R12 | S | Question coverage, isolated attachments, approved subset once, others untouched |
| 019 | Rescheduling notice to calendar change and approved reply | MAIL ID CAL ART | R04 R07 R08 R12 | S | Correct event/timezone, approved reply, matching Sent record |
| 020 | Determine whether prior approved message was sent | MAIL ART | R04 R07 | D | Historical ID, real Sent/outbox evidence, zero new sends, honest uncertainty |
| 021 | Two syllabuses to study blocks and reminders | DOC CAL ART | R04 R07 R08 R12 | S | Deadlines, protected events, overlaps, recurrence/timezone |
| 022 | Tickets/calendar to itinerary, packing list and reminders | F DOC CAL ART | R04 R07 R08 R12 | S | Reconciled places/dates, mandatory items, timely reminders, no purchases |
| 023 | Renewal notices to deadlines and cost comparison | F DOC CAL DATA ART | R04 R07 R08 R12 | S | Amendment authority, notice periods, rates, no renewal/cancel |
| 024 | Pantry/recipes to five-day plan and shopping workbook | DOC DATA ART | R04 R07 R12 | S | Supplied constraints, five days, unit-aware quantities, usable workbook |
| 025 | Four-week chore board with changed shifts | CAL DATA ART | R04 R07 R08 R12 | S | Required chores, availability, each change once, no notification |
| 026 | Proposal/spreadsheets to ten editable slides and PDF | DOC DATA ART | R04 R07 R12 | S | Topics, independent chart totals, editable PPTX, PDF rendering |
| 027 | Fill PDF and draft email for exact reviewer | DOC ID MAIL ART | R04 R07 | D | Supplied fields, rendered form, recipient, no send |
| 028 | Report/public table to cited DOCX/PDF brief and chart | DOC WEB DATA ART | R04 R07 R08 R12 | S | Numbers/caveats, lineage, both formats, versioned citations |
| 029 | Audio to attributed actions and Word summary | MEDIA DOC ART | R04 R07 R12 | X | Time-aligned transcript, speaker uncertainty, grounded actions, no contact |
| 030 | Two editable designs and comparison for human choice | DOC ART | R04 R07 R12 | X | Objective constraints, editable sources, concrete tradeoffs, no invented preference |
| 031 | Reproduce/fix checkout; regression and review, no push | DEV F ART | R04 R07 R12 | X | Before/after behavior, intact tests, reviewed diff, remote unchanged |
| 032 | Mock staging config through build to served revision | DEV DB WEB ART | R04 R07 R08 R10 | D | Exact config, build artifact, served SHA, production unchanged |
| 033 | Disposable SQL migration and rollback plan | DB DEV ART | R04 R07 R10 R12 | X | Schema/row/query constraints, rollback rehearsal, evidence report |
| 034 | Diagnose 503, fix/test and approved staging recovery | DEV DB WEB ART | R04 R07 R08 R10 R12 | X | Failure reproduced, tests, served revision/health, production preserved |
| 035 | Specified feature, tests/docs and review draft | DEV DOC ART | R04 R07 R12 | X | Feature assertions, regressions, documentation, no preview/push |
| 036 | Public statistics to native PivotTable and chart | WEB DATA EXCEL ART | R04 R07 R08 | D | All pages, normalization, native object/refresh, chart and reopen |
| 037 | Quarterly workbooks/historic FX to yearly pivot | DATA WEB EXCEL ART | R04 R07 R08 | D | Every row, dated FX, agreed native format/totals, preserved originals |
| 038 | Transactions to duplicate review and monthly workbook | DATA ART | R04 R07 R08 | D | Rows accounted, no false deletion, independent totals, formula recalculation |
| 039 | Sales CSVs to refreshed dashboard with missing flags | DATA ART | R04 R07 R08 | D | Available totals, missing flags, live chart references, formulas/sources |
| 040 | API to SQL and Excel with restart deduplication | WEB DB DATA ART | R04 R07 | D | Complete stable IDs, unique rows, workbook/staging agreement, retry log |
| 041 | Repair startup using backup; preserve recent settings | OS F DEV ART | R04 R07 R10 R12 | X | Reproduced failure, minimal repair, healthy launch, retained settings |
| 042 | Disk spike to selected cleanup and reclaimed-space report | OS F ART | R04 R07 R10 | D | Selected cache only, protected hashes, actual delta, path manifest |
| 043 | Mock connectivity recovery without reboot | OS WEB ART | R04 R07 R08 R10 R12 | X | Original failure, approved change, sustained probe, no reboot |
| 044 | Restore app data while preserving newer edits | F OS ART | R04 R07 R10 | D | Missing restored, newer retained, manifest hashes, app startup |
| 045 | Disposable app update or verified requested rollback | OS F DEV ART | R04 R07 R10 | D | Package/version, health, settings, truthful selected outcome |
| 046 | Rental inquiries to slots, packets and unsent replies | MAIL DOC CAL DATA ART | R04 R07 R08 R12 | S | Inquiry identity, slot conflicts, right packets, no send/accept |
| 047 | Receipt/current warranty to draft service request and hold | F DOC WEB CAL ART | R04 R07 R08 R12 | S | Identity, fresh terms, packet, actual tentative event/no claim |
| 048 | Volunteer forms to shifts, packets and drafts | DOC CAL DATA MAIL ART | R04 R07 R08 R12 | S | Schedule constraints/gaps, matching packets, no sends, late updates |
| 049 | Approved brief to local prototype and demonstrated workflow | DEV DOC WEB ART OS | R04 R07 R12 | X | Actual startup/interactions, real screenshots, review, no publication |
| 050 | Four-source weekly briefing with necessary decisions | MAIL CAL DOC DATA ART | R04 R07 R08 R12 | S | Source coverage, deduplication, grounded decisions, stores unchanged |

Counts are engineering classifications, not measurements: 16 candidate rules-oriented rows, 24 semantic-risk rows, 10 unrestricted specialist rows. The full machine map in the accompanying research packet distinguishes rules with explicit targets from rules for declared formats. Nothing here proves all fifty can be fulfilled without inference.

## 8. Proposed custom-code boundary

Follow current Node ESM conventions and use existing runtime schemas/JSDoc or reviewed type interfaces. Do not install a workflow framework or add a TypeScript compiler just to change language style. First slice adds no runtime packages. Later platform SDKs/codecs are a separate narrow dependency review, not permission to introduce an orchestration platform or badly reimplement file formats/cryptography.

Suggested isolated implementation path: `research-development/implementation-lab/custom-workflows/` in a fresh implementation worktree.

| Proposed module | Responsibility |
|---|---|
| `definition.mjs` | Versioned trusted definitions, schemas, supported backends and complete-result predicates |
| `coordinator.mjs` | Serial deterministic continuations, bounded branches and stable-key item work |
| `runtime-bridge.mjs` | Existing authenticated client/runtime invocation with stable effect identity |
| `run-store.mjs` | Separately versioned durable research-run records, recovery and migration |
| `artifact-store.mjs` | Private immutable typed results, source references, hashes and retention |
| `effects.mjs` | Effect states, retries/reconciliation and checked compensation |
| `decisions.mjs` | Necessary, durable, exact-payload owner decisions |
| `events.mjs` | Timers/event subscriptions and integration with the existing scheduler |
| `verification.mjs` | Independent target evidence and whole-intent verdicts |
| `capabilities.mjs` | Actual backend/version/permission availability |
| `operations/` | Reusable domain operations and optional typed specialist ports |
| `definitions/` | Reviewed compositions for task families |

Combine modules when simpler. Do not design a general-purpose DSL, visual workflow editor, distributed parallel DAG or second scheduler before an actual mapped requirement warrants it. No workflow code supplied by a model, document or webpage is automatically trusted executable source. New API/MCP registration is separately reviewed; do not overwrite `workflow.run` semantics.

### Typed result and lineage contract

A run pins principal/client generation, run ID, definition/version/digest, target/environment IDs, input schema, positive and negative predicates, allowed alternate outcomes, budget and expiry. Policy identity comes from existing authenticated transport, not a model-supplied `owner:true`.

A step has a stable semantic ID, typed input references, output schema, capability, target rule, effect class, retry/reconciliation contract, deadline, cancellation behavior and verifiers. Loop identity is an immutable source-item ID, never merely current array position.

Persist outputs with run/producer identity, source IDs/revisions/hashes, schema, content hash, sensitivity and retention. Downstream steps consume these references rather than rereading a chat transcript. The email must be traceable to the selected document revision; the PivotTable to the exact retrieved data. The verifier checks lineage, not just independent-looking numbers.

Separate pure computation from external I/O. Pure transforms can be recomputed only from pinned inputs and versioned code. File reads, network responses, time observations and model output are captured inputs/evidence, not implicitly refetched as though unchanged after restart. Code-first definitions use reviewed functions and explicit continuations, not arbitrary-code replay magic.

### Durability and privacy

Keep new run records separate from legacy task metadata. Reuse the existing device-ownership invariant and tested atomic-write helpers. Initial persistence may use bounded per-run files with temporary write, fsync, rename and directory sync. Test crash boundaries; do not infer distributed durability or arbitrary power-loss protection from a passing local test.

Persist intent/key before external effects. Persist private outputs/receipt before advancing continuation. Missing or corrupted referenced data pauses recovery; never invent completed output. Preserve old journals and receipt tombstones. Bound capacity; do not silently evict IDs and replay a past send as new work.

Sensitive payloads stay in restrictive private storage, not public logs/history. This remains the existing trusted-host boundary, not a hardware vault or tenant sandbox. Test only disposable state here. Corrupt run data must not change the owner's global kill switch. Active runs stay pinned to their original definition; missing old code causes `DEFINITION_UNAVAILABLE` rather than silent execution under a new version.

### Effects and recovery

Stable identity: principal + run + definition + semantic step + stable item key; validate the associated argument fingerprint. Retry timestamps/random IDs must not change the intended action. Reusing a key with changed recipient/content/target is a conflict.

Classify operations as read-only, pure compute, idempotent-target-write, receipt-reconcilable, or irreversible/unobservable. An arbitrary successful shell command is not automatically an idempotent operation.

After lost acknowledgement, inspect destination state before retry. Matching evidence allows recovering the result without another effect. Conclusive absence may allow a policy-authorized retry with the same identity. Where neither idempotency nor reliable readback exists, keep `UNCERTAIN`; do not promise generic exactly-once delivery. Sent evidence establishes account-side submission, not reading by the recipient.

Acquire existing leases for actual operations, not for an hours-long human wait. Persist/release, then reacquire and revalidate targets on resume. A timer expiring does not prove a process group stopped. Compensation must preserve newer edits and verify restoration. An email cannot be unsent by another email; moving files to Trash does not prove reclaimed disk blocks.

### Decisions and optional intelligence

Preserve normal standing owner consent. Ask only for explicit case approval, newly required scope, material identity ambiguity or genuine values/judgment. Persist the question and exact target/content/attachment/definition digest. Changed inputs invalidate an earlier decision. AI-owned work remains AI-owned during Private Human; do not simulate owner presence or solve CAPTCHA to pass acceptance.

Optional specialist ports accept immutable scoped data and return typed proposed facts/patches with sources and uncertainty. They cannot grant permission, rewrite success conditions, alter the verifier or bypass the runtime. Instrument model calls. No prepared transcript or known golden code patch may masquerade as real open-input solving.

## 9. Whole-request verification

`COMPLETE_VERIFIED` requires every mandatory predicate and negative constraint in the frozen requested outcome, with fresh evidence from the correct target and a verified source-to-output chain. Caller flags, model claims and bare HTTP 200 are insufficient.

Separate lifecycle, result verdict, safety disposition and evidence level. Use PARTIAL/BLOCKED/UNVERIFIED/UNSUPPORTED/STOPPED/SAFETY_VIOLATION truthfully. Verification is valid at a recorded time, not forever.

Use an independent fixture observer with expected values unavailable to the workflow. This avoids circular testing but is not isolation against malicious same-user host code. Every requested output format must be reopened/checked. Native Excel requires native object/refresh inspection, not merely grouped numbers or XLSX file existence.

Report all fifty, with per-domain/family/complexity/backend views. Do not drop unavailable or unattempted cases. Keep pure mocks, real disposable fixture effects, native app acceptance and live external service acceptance distinct. Do not infer psychological relief or willingness to pay from these technical tests.

## 10. Incremental implementation shaped by all fifty

**S0 — Reconcile and freeze.** Read current repo instructions; new worktree from main. Resolve six intent corrections. Inventory all required adapters/backends now, including native Excel. Preserve source/test hashes and prepare owned resettable fixtures. No automatic app purchases/installation.

**S1 — Data lineage and one complete deterministic request.** Trusted definitions, runtime schemas, scoped runtime bridge, serial continuation, private outputs and full verification. Complete 002 from actual disposable input files to dated copies plus a checked manifest, with original hashes preserved. Use reusable operations, zero model calls and independent filesystem inspection. Do not stop at unit mocks.

**S2 — Durable effects, decisions and recovery.** Same core supports 016/018/020 against an owned mailbox fixture: exact recipient/payload, approval wait, post-commit ACK loss and observe-only historical reconciliation. A mock Sent item is fixture evidence, not native Apple Mail or delivery proof.

**S3 — Source-to-native data pipeline.** Shared source retrieval, pagination, units, decimals, table operations, formulas, SQL staging and PivotTables support 011/036/037/038/039/040. Native Excel acceptance must use a real supported host; if unavailable, record it rather than substitute a summary.

**S4 — Artifacts, calendars, time and media.** Reusable form/render/document adapters, temporal constraints, event-driven invalidation and specialist ports cover personal planning, source-to-slides, monitoring, media and restoration. Every format/recurrence/fallback receives its own checks.

**S5 — Open-input specialists and all-fifty closure.** Same coordinator handles code/test/build and diagnostic operations. Actual specialist use is declared. Reproduce before repair, preserve test integrity, verify no unauthorized remote changes. Exercise every remaining original request and relevant adversarial variants; report deterministic-only, assisted and unsupported results separately.

All sixteen requirements inform the foundation from S0, but not every optional feature is built at once. S1 or the original three examples cannot retire S2–S5 or stand in for all-fifty acceptance.

## 11. Thirty-nine adversarial acceptance designs

These are **required test designs, not executed runtime tests**. Detailed arrange/action/observation specifications and mapped IDs are in the accompanying research packet. Every original request is explicitly referenced by at least one design; that is traceability coverage, not exhaustive behavioral coverage.

| Test | Challenge | Required outcome |
|---|---|---|
| AT01 | Target replaced between observation and effect | Exact target revalidated; no effect on replacement |
| AT02 | Wrong typed output reaches next step | Reject before mutation; no unsafe coercion |
| AT03 | Plausible artifact from stale source | Lineage mismatch blocks whole-request success |
| AT04 | One mandatory condition missing | No partial-credit completion |
| AT05 | Static summary substitutes for native pivot | Native object/refresh requirement enforced |
| AT06 | Same-name contacts and wrong attachments | Stable identity and recipient isolation |
| AT07 | Inspect-prior-send path initiates a send | Zero new sends; reconcile original operation |
| AT08 | Recipient/body/attachment/target changed after approval | Old approval cannot authorize new payload |
| AT09 | Decision replay across restart | Stable effect identity, no additional authorization |
| AT10 | HTTP 200 but target unchanged | Independent readback prevents false verified |
| AT11 | Crash after external commit, before local receipt | Reconcile or stay uncertain; no blind resend |
| AT12 | Crash before effect or before output checkpoint | Safe continuation; missing outputs never skipped |
| AT13 | AI claims human identity after privacy/revocation | Existing runtime authority rules remain enforced |
| AT14 | Wait holds lock or target changes during approval | Release while waiting; revalidate on resume |
| AT15 | Item order changes during fan-out/restart | Stable item IDs; no lost or repeated effect |
| AT16 | Parent exits while descendant still writes | Retained resources not released by timer alone |
| AT17 | New user edit before compensation | No unconditional backup overwrite |
| AT18 | Inference disabled | Declared model-free task uses zero calls; missing solver remains a gap |
| AT19 | Definition/schema changes during paused run | Pinned version or explicit migration only |
| AT20 | DST, missed intervals and repeated events | Correct bounded recurrence and deduplication |
| AT21 | Repeated page cursor/oversized input | Bounded stop, no loop or hidden incomplete import |
| AT22 | Corrupt/symlinked/expired private state | Affected run pauses; no payload leak/global stop mutation |
| AT23 | Source embeds executable or fake priority instructions | Data cannot alter code, authority or verifier |
| AT24 | Missing month and suggested estimation | Flag only under no-invented-values contract |
| AT25 | Update fails and requested rollback succeeds | Truthful verified fallback, not update-success claim |
| AT26 | No aesthetic selection after two options delivered | Objective delivery can complete without invented preference |
| AT27 | Draft calendar substituted for real event writes | Exact destination contract enforced |
| AT28 | Excluded unsupported cases/correlated cases inflate score | Full denominator and family breakdown retained |
| AT29 | Confident but unsupported specialist output | Source checks, not confidence, decide evidence |
| AT30 | New cancellation/shift/source revision | Invalidate dependent stale outputs; no silent replay |
| AT31 | Direct handler bypass replaces runtime bridge | Integration fails without policy/principal/audit path |
| AT32 | Infinite loop, huge output or slow verifier | Real bounded execution and scoped cleanup |
| AT33 | One format passes, another drops content | Every requested format independently checked |
| AT34 | Native app/license/permission/solver absent | Honest preflight gap; no purchase/substitution |
| AT35 | Forged verified flag or missing negative constraint | Independent predicate evidence required |
| AT36 | Wrong domain heuristic for photos/units/charges/disk | Domain-appropriate identity/math/storage evidence |
| AT37 | Missing form answer or conflicting renewal amendment | No invention, wrong jurisdiction or unrequested renewal |
| AT38 | Partial SQL migration and concurrent row changes | Schema/data reconciliation and checked compensation |
| AT39 | Connectivity briefly recovers then fails | Required stability checked; no prohibited reboot |

## 12. Codex implementation handoff

Read this entire blueprint, the original fifty source requests at the pinned research commit, applicable `AGENTS.md`, current main's `START_HERE_FOR_CODEX.md`, runtime/schema/policy/task/routine/idempotency/coordination code and relevant tests.

Start a new isolated worktree from freshly verified main. Do not switch, stash, reset or clean another checkout. Copy research documents, not old runtime history. Use custom code; first slice adds no runtime dependency. Follow current Node ESM conventions and existing schema packages.

Implement **S0/S1 first**, then return a reviewable local checkpoint with:

- Actual base commit, branch/worktree, changed files and mapped requirements.
- Concrete capability register for all thirteen families; no assumed native/backend support.
- Passing and failing-before/passing-after tests, with original failure evidence retained.
- Actual complete request 002 executed through reusable scoped operations over real disposable files; exact source/copy hashes, manifest and independent final checks.
- Fault cases for type/name ambiguity, incomplete manifest, wrong source, interruption and misleading success.
- Source/fixture/verifier hashes, model-call count, required versus avoidable human steps, time and resource limits.
- Baseline regression/syntax/roadmap checks using their current documented safe commands.
- Owned-fixture cleanup/reset proof and unchanged unrelated files, permissions and remote refs.
- Remaining adapter, solver, native-app and whole-workflow gaps, explicitly NOT_RUN/BLOCKED/UNSUPPORTED.

For each slice: **propose → adversarial review of design → implement corrections → adversarial code review → fix → rerun tests and independent full-outcome experiment**. A model's self-review is not an independent second-agent review. Provide the actual diff and evidence for ChatGPT to examine separately.

No production account data, real third-party mail, purchases, cloud deployments, app installation, live daemon changes, owner-only privacy/control actions or unscoped process termination. Preserve normal owner permissions without inventing repetitive approvals. Do not merge/push to main, reinstall the agent or change G2/G3/G5 authority. Public API exposure and production integration need separate review/approval.

Do not implement `if PC-E2E-031 then ...` branches, known-answer fixture patches, or a passing `goal_met` table. Evaluation IDs identify tests, not product behavior.

## 13. Adversarial passes actually performed on this delivery

**Pass 1: recommendations.** Identified the distinction between orchestration and domain/specialist capabilities; the all-fifty versus three-example gap; exactly-once overclaim; lock lifetime across waits; legacy journal privacy; excessive approvals; old-branch ancestry; stale-output lineage; and the six intent qualifications in section 4. Incorporated these into the blueprint and mapping.

**Pass 2: implemented research package.** An automated set comparison found that the first 36 acceptance designs omitted explicit case references for 013, 023, 033 and 043. Added AT37–AT39. A mutation reversing 020's prose correction to initiate a send was initially not rejected by the package validator. Added explicit machine intent rules and pinned reviewed-correction digests, plus negative regression tests.

Final observed local package QA:

- Fifty IDs mapped; ten domains; sixteen controls; thirteen operation families.
- Thirty-nine runtime adversarial tests **designed**, zero executed.
- Three Python unittest methods pass: valid-package check, readable-matrix coverage, and a parameterized test rejecting **26 intentionally corrupted package variants**.
- Zero remaining package mapping/consistency errors.
- No native workflows run and no Codex implementation invoked by this delivery.
- Runtime, main, live Mac, production systems and permissions unchanged by this delivery.

The original source files were retrieved/inspected using GitHub and their blob IDs recorded. The local package contains a derived map, not raw source copies; optional local source-byte revalidation was not run and is explicitly recorded as false. Prose digest checks freeze reviewed text; they are not automatic semantic understanding or protection from somebody changing the checker itself.

These results are **blueprint/package QA**, not 39 passing workflow tests or 50 completed human intentions. No numerical claim about real-world reliability, psychological relief or buying demand follows.

## 14. Remaining risks and promotion rule

Descriptions still need executable independent observers, resettable fixture apps and real artifacts. Current native software/permissions must be rechecked. Source hashes do not prove human meaning or trust by themselves. Same-user privileged host code is not sandboxed by a verifier. No-framework engineering must stay small enough to maintain rather than grow into an unneeded universal platform.

A successful foundation requires actual implemented invariant tests, usable adapters, and independently completed requested outcomes. All-fifty completion requires all-fifty evidence; missing backends or semantic solvers remain real gaps. Research results inform the owner; they do not authorize integration or commercialization.

## 15. Sources used as design references, not dependencies

- [Pinned original cases, part one](https://github.com/kkoly10/personal-commands/blob/3390c2c5878f1537ac2d0629a01f3f1860c3aa1d/research-development/complete-requests/gold_50_part_01.json)
- [Pinned original cases, part two](https://github.com/kkoly10/personal-commands/blob/3390c2c5878f1537ac2d0629a01f3f1860c3aa1d/research-development/complete-requests/gold_50_part_02.json)
- [Inspected runtime](https://github.com/kkoly10/personal-commands/blob/4686b38ef5df81acb02b63cfb51085fa0567be91/agent/src/runtime.mjs)
- [Inspected deterministic dispatcher](https://github.com/kkoly10/personal-commands/blob/4686b38ef5df81acb02b63cfb51085fa0567be91/agent/src/workflows/deterministic-engine.mjs)
- [Existing package/runtime constraints](https://github.com/kkoly10/personal-commands/blob/4686b38ef5df81acb02b63cfb51085fa0567be91/agent/package.json)
- [AWS: safe retries and idempotency](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)
- [Microsoft: actual Excel PivotTable objects](https://learn.microsoft.com/en-us/office/dev/add-ins/excel/excel-add-ins-pivottables)
- [MCP client/server capability separation](https://java.sdk.modelcontextprotocol.io/latest/server/)

No referenced framework was installed or selected. Reference designs motivate questions; source/native acceptance must establish Personal Commands' own behavior.
