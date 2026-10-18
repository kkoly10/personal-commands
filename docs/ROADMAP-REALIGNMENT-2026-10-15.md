# Roadmap realignment — authoritative execution order

As of October 15, 2026 (America/New_York). This replaces conflicting work-order text, not the original feature commitments.

**Current execution status (October 17):** see [Project status](PROJECT-STATUS.md)
and the latest entries in [the roadmap ledger](ROADMAP-STATUS.json). G2 is
owner-deferred again; G3's runtime is installed with final provider/human
acceptance open. Dated counts and workstream snapshots below preserve earlier
checkpoints and must not override the current ledger.

## Product decision

Build a genuinely useful personal assistant first. Persistent owner-authenticated Trusted Host Full, no mandatory timeout and minimal unnecessary approvals remain the intended personal experience. Routine development, Git, browser/app work, ordinary communication, verified credential fill and routine SaaS administration should execute under standing owner authority. ASK is for exceptional risk or unresolved target context. Private Human, emergency stop, hard-danger blocks and provider-owned authentication remain authoritative.

One Mac execution service supports independent human, AI and deterministic clients. Authorization profile, authenticated caller identity, session privacy, task ownership and resource leases are separate concerns. Commercial Guarded Full is a later execution boundary, not extra repeated prompts forced onto the founder.

## Phone-first correction (October 16, 2026)

Normal Trusted Owner operations execute from ChatGPT on the phone. Do not make the Mac's native Control window a mandatory workflow for routine Git or full-stack work. G1/G2 must prioritize phone-command availability, automatic owner-account development-target verification, and nonblocking recovery. Authenticated owner phone approval of exceptional ASK actions moves forward as a prerequisite for any such mobile workflow; the complete remote viewer/PWA experience remains in G4. Distinguish live iPhone acceptance from source/test success; preserve Private Human, system authentication and the emergency stop. See PHONE-FIRST-OPERATING-CONTRACT-2026-10-16.md.

## October 16 command-first override

The owner prioritizes actual command functionality over further approvals, signing or enrollment features. Existing Full, Private Human, kill switch and actual provider requirements remain intact. Do not add new Mac-local approval prerequisites to ordinary tests. Run FS-0 through FS-9 and tool-by-tool connected acceptance now; defer authorization feature expansion without removing the original specifications.

Latest connected Mac service source: 8327d31, with bounded timeout enhancement installed and Full Control retained. Recorded evidence: 104 tool calls, 98 positive responses, 71 distinct operational tools with positive calls, one FaceTime-not-running condition, one Chrome-modal UI failure and four client discovery gaps. 105 operational commands exist in the runtime while only 101 are callable from this ChatGPT session.

Chrome crashed and was recovered from known stale macOS crash dialogs, but prior browser tab restoration remains unverified. The localhost GET probe is installed and source-tested but is missing in the callable catalog. Two added workstreams QA-02 and QA-03 preserve the original eight gates and 1,169 fragments. Read the command-quality master and matrix for current details.

## Evidence before claims

The committed multi-client baseline is bfc12845bcb153559d453494b73cce5b22548e18. Owner-authentication code is uncommitted WIP above a84f0ad9e70873919e21c5408e9422739127bb08 and is frozen by per-file hashes in the evidence register. These are NOT one combined installed release. Live service was observed in Developer mode.

The full independent local baselines reproduced: **126 passes, one native-helper skip** for multi-client, and **159 passes** for owner WIP. Tunnel test files were included in both. This supersedes the stale claim that the multi-client tunnel test must still hang; it does not prove live outage/reboot recovery. New serial probes identify ten code defects, four integration gaps and two guarantee limitations. All remain open; this realignment does not silently fix runtime code.

## Execution gates

| Gate | Work | Exit criterion |
| --- | --- | --- |
| G0 | Evidence and source reconciliation | One declared release candidate, no overwritten WIP, reproducible independent baselines and complete roadmap traceability. |
| G1 | Personal privacy, owner control and safe Full activation | Fix privacy failures and release-critical authorization/output defects; prove owner activation, revoke, persistent trust and narrow recovery controls without routine approval friction. |
| G2 | Original full-stack benchmark FS-0 through FS-9 | Revalidate local code/terminal/Git and disposable Vercel/Supabase/environment workflows under the intended owner profile; prove cleanup, correct targets and a complete flagship workflow. |
| G3 | Safe concurrency and AI-independent personal workflows | Authenticated actual clients, task/process-lifetime leases, durable jobs, human-vs-AI routing and no-AI workflow execution pass real integration tests. Minimum collision guards precede any concurrent live use. |
| G4 | Original personal remote experience and remaining integrations | Encrypted viewer, continuous capture, native input, PWA usability, human handback, recovery and remaining personal features are validated without an AI dependency. |
| G5 | Personal Assistant 1.0 qualification | At least 100 distinct supported real tasks; >=95% successful with legitimate handoffs reported separately; no observed secret disclosure, near-zero wrong-target actions, restart/reboot recovery and useful daily use. |
| G6 | Conditional commercialization | Only after personal utility: enforceable Guarded execution, secure enrollment/update/recovery, external security review and limited pilot. No billing or enterprise administration before personal value. |
| G7 | Deferred platform expansion | Windows, optional local AI and native mobile only after measured need; retain the backlog rather than silently dropping it. |

Gates are dependency priorities, not a reason to postpone a small prerequisite. Minimum task safety is mandatory before concurrent live use; authentication improvements necessary for cloud work occur before the relevant FS case. Email and consumer controls do not replace full-stack-first work. Preserved version labels v0.5–v1.0 describe component scopes, not a claim of release completion.

## Additions advanced ahead of the old schedule

The architecture already said AI was optional. Multi-client resource coordination and deterministic email/download templates implement that vision earlier; they do not prove a completed PWA, job scheduler, durable queue or autonomous multi-provider operation. Scope records SCOPE-001 and SCOPE-002 retain every earlier task: displaces is an empty array. New work must state purpose, dependencies, acceptance evidence, delivery state and any explicitly displaced item.

## Retained commitments

All original full-stack phases FS-0 through FS-9 remain intact. Remote continuous capture, native input, encrypted viewer, iPhone/PWA tests, phone approval/recovery, standing policies, task grants, durable jobs, installed restart/reboot and the 100-task benchmark remain OPEN. Existing files/downloads/apps/Git/FaceTime functionality is preserved; Messages/media and further tactile work are lower priority. Commercial onboarding, RBAC, billing, marketing and Guarded execution remain conditional. Windows, native mobile and optional local AI remain in the deferred backlog.

The source-plan archives and exact list-fragment traceability retain 1169 fragments across 16 documents. These are requirements, constraints and test steps grouped into 59 workstreams—not 1169 individually built features. Non-list prose is retained in complete source archives.

## Historical workstream register at realignment

| ID | Workstream | Gate | Source implementation / evidence | Open findings |
| --- | --- | --- | --- | --- |
| BASE-01 | Unified release-candidate integration | G0 | PARTIAL / BASELINE_TESTED | — |
| GOV-01 | Roadmap/source/evidence governance | G0 | IMPLEMENTED / BASELINE_TESTED | — |
| CONN-01 | Connection diagnosis and automatic recovery | G2 | PARTIAL / HISTORICAL_LIVE | — |
| CONN-02 | Agent restart, reboot/login, idle and sleep/wake | G1 | PARTIAL / NOT_LIVE_REVERIFIED | — |
| CONN-03 | Independent transport fallback | G4 | UNBUILT / NOT_VERIFIED | — |
| AUTH-01 | Persistent low-friction Trusted Owner | G1 | PARTIAL / BASELINE_TESTED | — |
| AUTH-02 | Canonical action and executable classification | G1 | PARTIAL / PROBE_FAILED | F01 |
| AUTH-03 | Standing permissions and low-friction policy precedence | G1 | PARTIAL / PROBE_FAILED | F05 |
| AUTH-04 | Usable scoped approvals and target wiring | G1 | PARTIAL / INTEGRATION_GAP | F03 |
| AUTH-05 | Complete outbound impact and data-egress manifest | G1 | PARTIAL / PROBE_FAILED | F02 |
| AUTH-06 | Approval integrity and rollback/replay lifecycle | G3 | PARTIAL / GUARANTEE_LIMITATION | F14 |
| AUTH-07 | Native trust-root authenticity and update integrity | G6 | PARTIAL / GUARANTEE_LIMITATION | F04 |
| PRIV-01 | Private Human survives expiry/disconnect until handback | G1 | PARTIAL / PROBE_FAILED | F08 |
| PRIV-02 | Unified local/remote in-flight privacy barriers | G1 | PARTIAL / PROBE_FAILED | F09 |
| PRIV-03 | Emergency stop and human takeover semantics | G1 | PARTIAL / BASELINE_TESTED | — |
| SEC-01 | Secret-safe model-visible output boundary | G1 | PARTIAL / PROBE_FAILED | F15 |
| SEC-02 | Sensitive surface recognition without routine-app false positives | G1 | PARTIAL / PROBE_FAILED | F16 |
| FS-0 | Connection gate | G2 | PARTIAL / HISTORICAL_LIVE | — |
| FS-1 | Coding loop and real-project engineering | G2 | IMPLEMENTED / HISTORICAL_LIVE | — |
| FS-2 | Terminal/process development capability | G2 | PARTIAL / HISTORICAL_LIVE | — |
| FS-3 | Git/GitHub including disposable remote push | G2 | PARTIAL / HISTORICAL_LIVE | F03 |
| FS-4 | Vercel development-only administration | G2 | PARTIAL / HISTORICAL_LIVE | F01 |
| FS-5 | Supabase account/scope and disposable project | G2 | PARTIAL / NOT_LIVE_REVERIFIED | — |
| FS-6 | Environment and secrets workflow | G2 | PARTIAL / PROBE_FAILED | F15 |
| FS-7 | Semantic SaaS navigation and target verification | G2 | PARTIAL / HISTORICAL_LIVE | — |
| FS-8 | Failure diagnosis and recovery | G2 | PARTIAL / HISTORICAL_LIVE | — |
| FS-9 | Flagship multi-service workflow | G2 | PARTIAL / NOT_VERIFIED | — |
| MULTI-01 | Per-client authenticated principal and revocation | G3 | SCAFFOLD / NOT_VERIFIED | — |
| MULTI-02 | Complete foreground resource conflict coverage | G3 | PARTIAL / PROBE_FAILED | F06 |
| MULTI-03 | Task-wide leases and resource snapshots | G3 | UNBUILT / INTEGRATION_GAP | F07 |
| MULTI-04 | Long-running job/process lifetime ownership | G3 | UNBUILT / INTEGRATION_GAP | F11 |
| MULTI-05 | Actual two-client concurrent acceptance | G3 | UNBUILT / NOT_VERIFIED | — |
| JOBS-01 | Durable task journal and resumable work | G3 | UNBUILT / NOT_VERIFIED | — |
| JOBS-02 | Uncertain effects, journal corruption and safe retries | G1 | PARTIAL / PROBE_FAILED | F12, F13 |
| AUTO-01 | AI-independent deterministic email/download templates | G3 | PARTIAL / BASELINE_TESTED | — |
| AUTO-02 | Human command path independent of AI-private denial | G3 | UNBUILT / INTEGRATION_GAP | F10 |
| AUTO-03 | Schedules, events, conditions and saved routines | G4 | UNBUILT / NOT_VERIFIED | — |
| AUTO-04 | PWA forms, history and no-AI action endpoint | G4 | SCAFFOLD / NOT_VERIFIED | — |
| REMOTE-01 | Continuous FrameSource and display discovery | G4 | PARTIAL / NOT_LIVE_REVERIFIED | — |
| REMOTE-02 | Native input, coordinate mapping and cleanup | G4 | SCAFFOLD / NOT_VERIFIED | — |
| REMOTE-03 | Encrypted viewer and one-time pairing | G4 | SCAFFOLD / NOT_VERIFIED | F08 |
| REMOTE-04 | Human/AI collaboration and handback | G4 | PARTIAL / PROBE_FAILED | F08, F09, F10 |
| REMOTE-05 | iPhone cellular, PWA usability and private file transfer | G4 | UNBUILT / NOT_VERIFIED | — |
| REMOTE-06 | Thin independent cloud control plane | G6 | SCAFFOLD / NOT_VERIFIED | — |
| PERSONAL-01 | Password brokerage and legitimate provider auth handoff | G1 | PARTIAL / HISTORICAL_LIVE | — |
| PERSONAL-02 | Owner remote phone approval and recovery | G4 | UNBUILT / NOT_VERIFIED | — |
| PERSONAL-03 | Ordinary email and attachment verification | G3 | PARTIAL / HISTORICAL_LIVE | F02, F10, F12 |
| PERSONAL-04 | File/archive/download/app/Finder/settings utilities | G4 | IMPLEMENTED / HISTORICAL_LIVE | — |
| PERSONAL-05 | Remaining integrations: calendar, research, docs and account context | G4 | UNBUILT / NOT_VERIFIED | — |
| PERSONAL-06 | FaceTime, Messages and media convenience backlog | G4 | PARTIAL / HISTORICAL_LIVE | — |
| PERSONAL-07 | Optional local TOTP broker | G7 | UNBUILT / NOT_VERIFIED | — |
| DIAG-01 | Permission, helper, mode, account and updater diagnostics | G2 | PARTIAL / BASELINE_TESTED | — |
| QA-01 | 100+ task personal qualification and reliability soak | G5 | UNBUILT / NOT_VERIFIED | — |
| COMM-01 | Guarded executor and external-effect mediation | G6 | UNBUILT / NOT_VERIFIED | F04, F14 |
| COMM-02 | Installer/updater, enrollment and device recovery | G6 | PARTIAL / NOT_LIVE_REVERIFIED | — |
| COMM-03 | Organization administration, commercial policy and self-hosting | G6 | UNBUILT / NOT_VERIFIED | — |
| COMM-04 | Billing, marketing, paid pilot and external review | G6 | UNBUILT / NOT_VERIFIED | — |
| EXP-01 | Windows agent | G7 | UNBUILT / NOT_VERIFIED | — |
| EXP-02 | Optional native iOS/iPadOS client and local AI | G7 | UNBUILT / NOT_VERIFIED | — |

## Next authorized engineering slice

Repair PRIV-01 and PRIV-02 first, with tests for session expiry, disconnect, local marker transitions, in-flight responses, revocation and explicit handback. Then reconcile owner policy/target/output protection and the minimum retry safeguards before enabling the new profile. Do not add broad UI polish or commercial features instead of closing these gates.

## Authoritative references

- [Machine-readable status](ROADMAP-STATUS.json)
- [Original requirement traceability](ROADMAP-TRACEABILITY.json)
- [Scope changes](SCOPE-CHANGE-REGISTER.json)
- [Foundation quality review](FOUNDATIONAL-QUALITY-REVIEW-2026-10-15.md)
- [Serial review protocol](SERIAL-ADVERSARIAL-REVIEW-PROTOCOL.md)
- [Original full-stack specification](PERSONAL-FULLSTACK-CAPABILITY-BENCHMARK.md)

## Automated documentation gate

Run npm run roadmap:check from agent/. Both existing CI jobs now include this check. It validates the preserved source inventory, workstream ownership, evidence links and 102 registered MCP tools plus two deterministic workflow templates. It cannot infer every internal semantic change; the serial review and scope-change record remain mandatory.

## Architecture coverage supplement

The [architecture-to-roadmap assessment](ARCHITECTURE-ROADMAP-FIT-2026-10-15.md) distinguishes reusable code, necessary shared refactoring and genuinely new modules. All current workstreams map to concrete contracts in [the architecture map](ARCHITECTURE-ROADMAP-FIT.json). This corrects the scope of the previous review: preserved requirements and passing existing tests were not a whole-roadmap architectural sign-off. Existing release gates and personal-first priorities are unchanged.

## Latest foundation repair checkpoint

[The repair checkpoint](FOUNDATION-REPAIR-CHECKPOINT-2026-10-15.md) records the integrated local batch: 240/240 tests plus eight repeated privacy/coordination runs, with Windows platform logic tested on Mac only. Earlier findings remain preserved; targeted local repair progress does not assert installed completion. Windows native automation, owner activation, real multi-client cloud workflows and commercial containment remain outstanding.

## Installed milestone update

The repaired runtime is now installed at commit `5c00aab` in Developer mode. [Native owner rollout](TRUSTED-OWNER-ROLLOUT-2026-10-15.md) is at the local human-authentication step. This supersedes earlier not-installed statements for the integrated components, not the completion status of each roadmap feature. Original cloud and reboot qualification gates remain open.

## October 16 simplified personal owner selection

The earlier hardware-backed owner enrollment is no longer on the standard setup critical path. [Simple Full Control](SIMPLE-FULL-CONTROL-2026-10-16.md) uses a local user-selected Trusted Host profile and protects the original privacy/stop semantics, with no Apple Team or provisioning. This is an explicit weaker threat model than a protected cryptographic owner broker, acceptable as a personal choice with disclosure. Commercial Guarded Full is later and not claimed by personal local consent. F19 tracks spurious Private Human transition notifications from unknown filesystem watcher filenames. Installed and live acceptance remain open until verified.

## Personal Full Control installed (October 16, 2026)

The simple control release is installed as 971b034 and has passed Restricted-mode health, stage/rollback checks, 280 source regressions, and six post-install process/privacy watcher checks. The Desktop shortcut is Personal Commands.app; the legacy Owner shortcut is retired. Hardware enrollment/Xcode is not the standard setup gate. AUTH-01 remains OPEN until the user deliberately selects Full and the live engine verifies it. Privileged cloud tests remain deferred until that selection.

## October 16: AI may open Personal Commands window

The owner explicitly requires an AI agent to **launch Personal Commands from chat** without having the human find/open it. The source fix is documented in [AI launch of Personal Commands](AI-OPEN-PERSONAL-COMMANDS-2026-10-16.md). `app.open`, exact shortcut launching and harmless focus/inspection are allowed, while pressing Enable Full Control or authenticating is for the human. F20 tracks the overly broad policy block. Seven focused tests passed locally, but subsequent host safety checks blocked the control-app build and retest; **no new installed release or live open-from-chat acceptance is claimed**. This does not reintroduce Xcode/weekly enrollment.

## Approved brand and visual design foundation (October 16)

The owner approved the second PC monogram. [The branding implementation](BRANDING-IMPLEMENTATION-2026-10-16.md) adds canonical SVG geometry, deterministic PNG and macOS icons, accessible light/dark semantic tokens, a website preview, a stable Dock launcher and an OpenAI plugin branding ZIP. It does **not** commercialize the product or start building the website. The Mac application must retain the previously owner-selected Full profile during a branding-only update. A public OpenAI plugin submission remains gated by developer identity verification and publisher review, not by local Full mode.
