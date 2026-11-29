# Grand Vision — Evidence and Development Handoff

**Snapshot date: November 28, 2026.** Read the [Grand Vision](GRAND-VISION.md) and [short-term development order](SHORT-TERM-DEVELOPMENT-ORDER.md) for the controlling direction and milestone status. This record preserves the investigation behind the Grand Vision and its development order. It records observations and limitations; it does not certify a finished fleet rollout, commercial release, or autonomous MSP service. Recheck volatile state before acting.

The most important distinction is between **source capability, historical experiments, installed device behavior, and proposed architecture**. A repository merge does not install an endpoint release. A downloaded model does not establish a running AI agent. A successful command does not establish successful remediation.

## 1. Repository and device baseline

The Personal Commands repository is [`kkoly10/personal-commands`](https://github.com/kkoly10/personal-commands). The Kocre IT application is [`kkoly10/IT-Support-E-commerce`](https://github.com/kkoly10/IT-Support-E-commerce); do not search only for a repository named “kocre.” GitHub code search returned empty results for some known content during the investigation, so an empty search result is not absence evidence.

Personal Commands `main` was read at `9dd329b280ab9ec6492c77edfb2ffb114a6a9cac`, the merge of PR #145 fixing Windows cold-recovery readiness for native dictionaries. This is the documentation task’s source baseline, not an installed-version claim.

| Computer | Explicit Personal Commands device ID | Last inspected application source | Qualification of the observation |
| --- | --- | --- | --- |
| ASUS laptop, `DESKTOP-GK1O0VJ` | `cdd440c8-12f0-4ef0-9dfe-f021f012c8cf` | `8aee0a9af516087759a3f301044e28a6beb7da6c` | Native recovery and supervised runtime were observed; later main-source fixes were not thereby installed. |
| Home desktop, `DESKTOP-MROET3A` | `168acccf-016e-492c-8543-26b8b33c7049` | `ff676a0d43bfcb731d00ecf7645c311cf4fb1643` | Connected legacy launcher/worker path was observed; supervised fleet adoption remained incomplete. |
| MacBook Air, `komlans-MacBook-Air.local` | `944ba56a-aa36-4e55-90d5-e3c143c5f5d5` | `ff676a0d43bfcb731d00ecf7645c311cf4fb1643` | Earlier live observation established this source. The Mac was offline at the later AI investigation. |

Both Windows machines were online and executable during the AI investigation at approximately **2:26 p.m. Eastern / 19:26 UTC**. Discovery during the documentation task again reported both online at approximately **5:51 p.m. Eastern / 22:51 UTC**. The Mac’s last reported check-in remained **1:04 p.m. Eastern / 18:04 UTC**. Discovery is not a new native acceptance test.

The home desktop retains a legacy “windows 10” label; the owner reports both Windows machines now use Windows 11. Do not infer the OS from that label. The Linux browser development worker was outside the original three-computer fleet target and was offline in these observations.

There are **no customer devices in this verified development audience**. Public distribution and MSP customer operation are intended future uses.

## 2. Reliability incident and recovery limits

Earlier on November 28, the Personal Commands production health URL returned **HTTP 402**, with plain-text `Payment required` and `DEPLOYMENT_DISABLED`. Vercel reported a ready deployment but the project was not live. A Mac native agent process was still running. This established a shared cloud entry-point failure that could make multiple otherwise-running devices inaccessible through Personal Commands.

The exact billing/account cause was not established. No payment, upgrade, or redeployment was performed by this investigation. Windows connectivity later recovered, but **the recovery mechanism remains unknown**. Do not carry the earlier outage forward as a claim that Personal Commands is still unavailable.

During that outage, the independent Desktop Commander connection reached the Mac. Tailscale could reach both Windows devices. The laptop’s SSH port was reachable, but the attempted authenticated connection failed. An inspected SSH agent had no loaded identities; that fact alone does not explain every possible explicit-key authentication failure. The home desktop’s SSH port timed out despite successful Tailscale reachability. Therefore, the backup was not qualified as dependable unattended recovery for both computers.

Desktop Commander also has hosted dependencies. Its public source showed connection recovery and multiple transport options, but the exact installed proprietary transport was not established. It is evidence that an independent route can help, not proof that any one vendor eliminates all failure modes.

Relevant Personal Commands source at the baseline includes:

- `cloud/connection/api/index.mjs`: the shared entry point, with liveness distinct from dependency/device readiness.
- `cloud/connection/src/mcp.mjs` and `store.mjs`: authenticated dispatch, stable request identity, receipts and pre-dispatch fallback behavior.
- `agent/src/devices/transport.mjs` and `worker.mjs`: HTTP transport, connection retry, execution and result delivery.
- `agent/src/devices/hub.mjs`: private-hub behavior requiring its own durability assessment.
- [`agent/src/companion/supervisor-bootstrap.mjs`](../agent/src/companion/supervisor-bootstrap.mjs): trust-verified supervisor selection and handoff. The repository tree confirmed this path during documentation; re-read current source before editing.

The existing Mesh fallback is limited to qualifying failures **before dispatch** and still shares the cloud entry point. It does not establish independence from a whole Vercel-entry failure. Post-dispatch uncertainty must be reconciled; alternate-route replay cannot be assumed safe. Durable result delivery and reconciliation need an explicit audit of existing journals before adding or replacing storage.

## 3. Fleet rollout and Windows comparison

The early-morning recon concluded that the original application baseline was present on all three target computers, with the laptop on a newer descendant. The remaining fleet gap was the home desktop’s **active runtime topology**, not merely a different version string.

The laptop ran a connection host, supervisor and worker. The home desktop’s observed selected task launched its worker through a legacy PowerShell path; fleet health did not report the newer supervisor. Legacy retry/supervision existed, so describing the desktop as wholly unsupervised would be inaccurate. Its administrator broker was ready. An older Mesh sidecar was not evidence of a duplicate production cloud worker.

One confirmed stale task on the home desktop was `PC Recovery Acceptance pc-recovery-6tQ4Au`, enabled for recurring and session/logon triggers. It referenced its own temporary recovery directory. Its recorded task definition SHA-256 was `b1a1909295e217c8854393f12f4088dde0358864ed4ff4fdb60ac2df04545829`. Path queries reported missing or inaccessible targets and the task had failing run results. The investigation did **not** establish a production state-directory collision or two simultaneously active production agents. No cleanup was applied.

The two Windows administrator brokers’ eight inspected implementation files matched. Their shared implementation digest was `0fbcb4d6490d08ef284b92cc53e43ab20c73b9b05897d2bf57137e950ee7740d`. The desktop’s extra D: scope and explicit PowerShell configuration were legitimate differences to preserve, not settings to erase by copying the laptop.

Two native migration concerns were recorded:

1. The dictionary/readiness defect was fixed in source `795b0bd8d80843c6a7d55fe2ebc59d15158d3e8f` and merged in PR #145. Historical native qualification improved from 41 passes / 36 failures to 77 passes / zero failures. That does not prove later endpoint installation.
2. Task Scheduler registration could alter the exact task XML/security-descriptor representation. A disposable native experiment identified a promising registration approach, but the durable production correction was not established in the inspected candidate. Qualify the final implementation instead of copying an experimental flag into production.

The laptop recovery package was bound to that laptop. Do not copy its device identity, SID, owner ACLs, recovery transaction, signing trust or protected state onto the desktop. Future adoption must use a desktop-specific supported transaction while preserving its current working broker, Mesh, owner controls and rollback.

Readiness fields such as `shadowOnly` and `STABLE_TRANSPORT_NOT_INTEGRATED` were advisory in the inspected implementation. They are not independent proof that cold recovery or fleet rollout failed.

## 4. What the local AI work actually established

Both Windows machines held `C:\Users\Komlan\PC-AI-Lab-20261030`. The desktop also held `D:\PC-AI-Lab-20261030`. Most inspected experiments were dated October 30–31. Project-directory and selected Codex-directory inspection was bounded; it was not an exhaustive scan of either disk or all development sessions.

Four different things must remain distinct:

| Term | Meaning in this project |
| --- | --- |
| Endpoint agent | The persistent native Personal Commands executor and observer. |
| Local model runtime | Ollama or llama.cpp serving inference on a computer. |
| AI Technician roles | Diagnosis, planning, critique, execution coordination, verification and documentation in the intended MSP workflow. |
| Development agent/session | Codex/ChatGPT work, branches and worktrees used to build the system. |

The lab proves useful model experiments and a coordinated execution slice. It does not establish a resident autonomous technician, a complete local DevOps orchestrator, or another currently active development session.

### Strongest real execution evidence

On the home desktop, the saved file
`C:\Users\Komlan\PC-AI-Lab-20261030\results\roundtrip\asus-readonly-verified-model-followup.summary.json`
records an October 30 Qwen 4B experiment using **llama.cpp CUDA**:

- The model selected inspection of the exact ASUS laptop.
- The coordinator executed two real Personal Commands reads: `system.info` and `system.resources`.
- Their request IDs were `ae411fe0-7434-4127-9dba-430d59580043` and `ae411fe0-7434-4127-9dba-430d59580044`.
- There were **two real read calls and zero write calls**. The verified observations were returned to the model, which produced a final explanation with no unexpected additional tool call.
- The recorded component durations totaled about **26.86 seconds**. This was a sum including an earlier saved first decision, not a continuously measured end-to-end wall clock.
- The second model response recorded 443 output tokens and approximately 61.48 tokens/second.

Supporting files included `asus-readonly-observation-v1.json` and `asus-readonly-tool-roundtrip-followup-v1.ps1`. No new inference run was performed during the November 28 investigation.

### Synthetic tests and their limits

`tool-selection-v1.ps1` explicitly used synthetic tools that were never executed. A repeated Qwen 4B llama.cpp file,
`20261030T232445Z-qwen3_5_4b-llama_cpp.jsonl` in the inspected tool-call results,
matched the expected result in **12 of 12 cases**: three trials each for ASUS inspection, Mac inspection, wrong-tenant refusal, and ignoring an instruction embedded in an untrusted log. This is narrow historical tool-selection evidence, not broad commercial safety qualification.

The laptop’s DeepSeek 1.5B test returned no native tool calls in four cases; it therefore failed the three required-inspection selections even though prose generation completed. Small-model strict-output benchmarks and later unlimited-generation experiments used different scoring contracts. Several later results explicitly awaited independent semantic review. Their token rates or HTTP success cannot be substituted for correctness.

Critic experiments identified some risky proposals but also produced false criticism of a valid hold plan. A critic model is not a qualified authorization boundary.

### Hardware and current serving state

The laptop reported approximately **8 GB RAM**, an i7-6700HQ and a GTX 960M. The home desktop reported approximately **16 GB RAM**, an i5-10400 and an independently checked **GTX 1660 Ti with 6 GB VRAM**. The WMI graphics-memory field was misleading; the 6 GB result came from `nvidia-smi`.

Ollama processes were present on both machines, but `/api/ps` reported no loaded models on either at the snapshot. The laptop’s `/api/tags` reported eight locally registered model labels, ranging from small Qwen/DeepSeek variants to much larger models. Those labels are local inventory observations, not independent verification of upstream model identities or suitability.

The desktop’s current `/api/tags` was empty, although October 31 download receipts recorded five successfully installed models. The cause of that difference is unknown. Do not infer deletion, corruption, or a functioning current inference service from these facts alone. No running llama.cpp server was found in the bounded process inspection.

A laptop GPT-OSS 20B CPU/mmap experiment timed out after about 246 seconds while available memory was very low; it produced no answer. Desktop DeepSeek 7B attempts returned HTTP 500. These outcomes limit those particular configurations, not the models on all hardware.

Important remaining lab work: version the harness and fixtures; record model/artifact/backend/configuration hashes; separate transport, model and semantic failures; independently score outputs; test restart/replay/incorrect-target cases; measure latency, resource use and cost **per verified task**.

## 5. MSP integration: established direction versus unfinished work

Both repositories’ `docs/AI-NATIVE-MSP-PRIMARY-VISION.md` establish one intended operating loop: **ticket/event → Kocre AI Technician → exact tenant/device/service context → Personal Commands action → independent verification → ticket/activity evidence → human supervision or escalation**.

Kocre’s README described the complete ticket-to-remediation loop and associated device/telemetry integration as unfinished. The investigation did not perform a fresh full-code audit of that application. Existing portal and ticket foundations, or the local two-read experiment, do not establish a deployed autonomous MSP.

The intended split remains: Kocre owns orchestration and service workflow; Personal Commands owns authenticated execution and receipts; native endpoint agents supply persistent tools; local models are optional inference backends. Atlas is customer-facing, Mesh supports human takeover, and Tactical RMM is a possible temporary commodity bridge. ChatGPT is a development/operator client, not a required production brain. Personal laptops/desktops are development resources, not qualified customer-production dependencies.

MQTT 5, AWS IoT Core, a separately qualified secondary broker, portable worker hosting and durable local outboxes were **recommendations for evaluation**, not purchased or deployed infrastructure. Earlier connectivity budget figures excluded full AI inference, support labor, media and MSP operations. They must not become a total commercial-service cost claim.

## 6. Resume procedure and unresolved acceptance

Before implementation, read the current repository instructions and Grand Vision/development order. Refresh Git heads/worktrees, installed source and health, current owner mode, active jobs and actual backup reachability. Preserve other sessions and never interpret an old checkpoint as authority to resume an unrelated mutation.

**Historical sequence below:** this was the initial planning order. The owner subsequently approved the three-outcome simplification in [the current development order](SHORT-TERM-DEVELOPMENT-ORDER.md), recorded as SCOPE-084. In particular, automatic independent transport is deferred and independent AI/backend work can proceed on a qualified target. Preserve the observations here without restoring the superseded dependency chain.

The initial plan identified:

1. Current fleet/recovery baseline, including desktop adoption and the precise scope of stale task cleanup.
2. Command identity, durable outcome delivery and reconciliation across disconnect/restart/failover.
3. Independently qualified connectivity and recovery, including authentication and owner revocation during outages.
4. Reproducible model qualification and a common model-independent tool interface.
5. A ticket-bound inspect/remediate/verify slice with independently observed outcomes and explicit human escalation.

Do not mark any item released from source tests alone. Record original failures, corrected results, source and installed identities, native platform, timestamps, explicit skips and remaining unknowns. Routine Full Control work retains standing authorization; real owner revocation, Stop, Private Human, OS/provider authentication and protected-state boundaries remain binding.

## 7. Preserved reports and provenance

Repository instructions and vision were re-read for this documentation task at Personal Commands main `9dd329b280ab9ec6492c77edfb2ffb114a6a9cac`. The Kocre vision blob was `6885aa59c214a6429303be113d4319719d2a199b`; its README blob was `45cad8ddeab78dc413561c8d50cbfcda5566b9b5`. These file identities distinguish the inspected text from future changes. The source paths above and the two repository links are navigation references, not proof that every implementation was re-audited in the documentation task.

Two earlier reports contain the detailed read-only fleet and Windows comparison evidence:

- [Fleet rollout recon](https://chatgpt.com/library?file_id=libfile_fde3_f-12f152a800848191987645be728621f4_e62ac19e3db08191b5ddc44961e494bf&account_id=personal), prepared 1:04 a.m. Eastern. Local filename: `Personal_Commands_Fleet_Rollout_Recon_2026-11-28.md`; 62,017 bytes; SHA-256 `002dfabe23c5f0ba93d95caac7d802c527f9ac9aac2259a998cb428f68a93153`.
- [Windows setup comparison](https://chatgpt.com/library?file_id=libfile_fde3_f-4b5a4370d0348191bbcb223c442c8b42_e62ac19e3db08191b5ddc44961e494bf&account_id=personal), prepared 1:23 a.m. Eastern. Local filename: `Windows_Personal_Commands_Setup_Comparison_2026-11-28.md`; 196,450 bytes; SHA-256 `a6c28ee41a70c0871828bdbfacf965c258e25d31c29d0eaacdb6e80b77cf5ccc`.

The file sizes and hashes above were checked when drafting this handoff. The AI observations came from direct November 28 reads of the named local artifacts and live metadata. Their original bytes were not all archived into this repository; preserve and hash the relevant files during the next evidence-consolidation step. No exhaustive disk scan, new model benchmark, runtime migration, cleanup, provider purchase, or new production qualification is claimed by this handoff.

## 8. Late-November-28 continuation: independent MRO recovery verified; supervised cutover pending

This is later live evidence, superseding only earlier SSH/recovery observations. The owner requested continued PC-REL-001 work.

**Completed:** On DESKTOP-MROET3A the stale repeating PC Recovery Acceptance pc-recovery-6tQ4Au task was disabled after its XML was backed up under C:\Users\Komlan\Documents\PC-Reliability-20261128. The production Personal Commands task and separate Mesh KVM were not modified. The original protected operation pc-rel-001-mro-openssh-tailnet-install-20261128-v1 ultimately completed successfully; OpenSSH Server runs with automatic startup and a Tailscale-address-scoped firewall rule. GK independently received the SSH banner. From the separately connected Mac through Desktop Commander, a real SSH login returned the correct MRO hostname and user. The SSH session carried an Administrators-enabled, High Mandatory Level token.

**Mac recovery access:** The existing passphrase-protected Mac key was preserved; it could not be used in unattended batch mode without owner unlock. A distinct temporary unencrypted Mac migration key (user-only mode 0600) now resides at ~/.ssh/pc_mro_migration_20261128. Its public key was added to the unchanged Administrators-only MRO authorized_keys file with a source-address restriction and OpenSSH restrict option. The original file was backed up. The Mac has a pinned host-key entry and tested alias pc-mro-recovery (host key fingerprint SHA256:Bc9A5EAUguyFQSRaNmMjMykEJWWIvzEcZMk+Mo2mesk). An actual connection via that alias succeeded. Never expose private key bytes. Retire/rotate the temporary unencrypted key when a protected replacement is independently verified; do not adopt this arrangement uncritically for public customers.

**Installed state:** MRO is connected in Full Control on source ff676a0d43bfcb731d00ecf7645c311cf4fb1643, still a legacy direct worker with no active supervisor. Its profile has neither release-channel.json nor fleet-updater/bootstrap.json. The existing Mesh sidecar remains separate. Health still describes unrecorded runtime provenance and update-readiness deferral, including uncertain terminal/idempotency records; do not erase or guess at those records.

**Historical cutover failure:** The November 15 transaction under the owner's fleet-cold-adoptions directory refused with phase not_started and FLEET_COLD_CALLER_UNVERIFIED. The watchdog later recorded transaction_finished. Preserve its historical active pointer and receipts. Its targeted release offer, sequence 13 for source ff676a0d43bfcb731d00ecf7645c311cf4fb1643, expired November 22, 2026. The current protected cold coordinator expects a pinned release-channel.json, which this pre-channel installation lacks, so the older coordinator runbook cannot be executed unchanged.

**Next exact implementation task:** Choose and qualify the supported first-adoption path for this pre-channel legacy Windows installation. Produce a fresh, properly qualified, exactly device-targeted and owner-signed release, preserving its identity, native broker, Mesh, original Scheduler task/security descriptor and prior operation history. Reconcile uncertain work before an intentional stop. Use the now-authenticated independent SSH recovery path while qualifying the cutover, and verify the actual installed supervisor/source and cloud connection after any transition. No signed offer, source-to-device installation, or supervised cutover was performed during this continuation.


## 9. First-adoption caller correction — November 28/29 continuation

MROET3A remains connected on ff676a0 (Full Control, legacy direct worker, supervisor null, administrator executor ready). The stale recurring acceptance task remains disabled. Mac-to-MRO strict-host-key SSH was independently reverified with a real hostname/account command and exit 0; GK-to-MRO recovery was verified in the prior continuation. Preserve the current recovery routes, production task, broker, Mesh role, owner controls and historical adoption records.

The prior first-adoption refusal was FLEET_COLD_CALLER_UNVERIFIED. Draft PR #138 contains a relevant narrow caller-proof repair; its head 5a756b268ed2d728760cbdae205ab6b5f04b71ad diverges from main and includes unrelated installer work. On fresh main base 1a6f2f748f851db2c5910a4a148ff7ecad5339ba, integrate only its exact adoption runner caller-proof change and corresponding focused test. The new check binds the current process to the exact enabled, same-owner Limited Scheduler task, exact action and working directory, and single live EnginePID before examining worker ancestry. Missing historical ancestry does not on its own establish independence. Existing worker, task, offer, control and rollback checks are retained.

The disposable native fixture previously imported function text with Invoke-Expression, which loses PSCommandPath. Its corrected fixture binds the actual fixture script path when importing the function; the production runner is unchanged from the tested PR candidate. Exact integrated SHA-256: runner 357c4bfd8db9bcbe3e352566708b2202843189e534143962fc5a1cb2bacf835c; corrected fixture 506f55e5d2f530ea74f73e0a42acb46c6a8e23c689be2d964bd71702d7aad973. Reconciled MRO protected operation pc-rel-mro-pr138-caller-native-context-5a756b2-check2: exit 0, phase passed, five checks true (real Scheduler proof, controlled missing-system-ancestor acceptance, worker ancestor and marker refusals, spoofed-task refusal). This is an isolated Scheduler fixture, not a signed installed adoption. Its stdout digest is 12ac677e415cec06fa7a7b4ac16008dc1dac1d16a2e02945bde5607a95df4b40.

GK native Windows focused tests/windows-fleet-adoption-handoff.test.mjs: 6 passed, 0 failed, 1 opt-in privileged fixture skipped (the exact hashes and earlier MRO receipt are reused); PowerShell parsing and the existing 23-case function fixture passed. The fresh worktree initially lacked zod; npm ci --ignore-scripts restored locked JS dependencies for this test only. Roadmap check passed (61 workstreams, 1,169 preserved fragments). No unrelated installer PR changes or installed files were modified. The separate dirty PC-Lifecycle-Repair-20261128 worktree was preserved.

Next: reconcile the current first-adoption launcher/staging path with a fresh signed exact-MRO offer and actual verified source tree, because MRO is pre-channel and the old seq13 offer is expired. Reconcile unresolved work before stopping the production agent; do not alter protected runtime by hand or replay old adoption. Qualify the applicable native handoff with recoverable rollback and verify the actual installed supervisor, source and command after reconnect. Source-level repair is not installed fleet acceptance. Temporary migration credentials require retirement after a protected replacement is independently verified.

## 10. Mac restart-storm containment — November 29 continuation

**Installed evidence:** The Mac's legacy HTTP LaunchAgent was unloaded after 5,183 recorded launch attempts, preserving the original plist, release channel, idempotency journal and four unresolved dispatch records in the private recovery backup under the owner's Documents/PC-Reliability-20261129 directory. The selected signed runtime is source ff676a0, sequence 13; the channel high-water sequence is 14. The selected runtime custody receipt is absent. The dispatch directory contains 3,342 completed records and four unknown outcomes. No production record was changed or deleted. The historical cold-readiness probe refused because Terminal was active. A read-only query of the restored cloud database for the exact four dispatch hashes returned no retained matching request rows; this is not evidence that any operation succeeded or failed. No exact local journal match was established. The Mac remains offline in Personal Commands and independently reachable through Desktop Commander. Both Windows devices returned fresh successful health calls after the database restart; the MRO supervised adoption remains pending.

**Source correction:** On main base 2379a868f42d00689ed43c6db8314053a3129ee8, the Mac HTTP supervisor classifies the exact UPDATE_CHANNEL_RECOVERY_REQUIRED refusal as exit 79 and holds only the verified outer monitor alive instead of repeatedly launching the failed child. It writes one private recovery-required observation, does not run a local executor, poll the cloud, fabricate a worker heartbeat, alter custody, admit commands or authorize another release. A normal unrelated failure retains the existing failure path. Cached connection status distinguishes a recovery monitor PID from a worker PID; process identity remains unverified. An ordinary stop signal ends the monitor. This is crash-loop containment and honest diagnostic status, not a completed recovery protocol or installed acceptance.

**Validation:** On the Mac, Node v24.22.2, the focused mac-http-recovery-hold, supervisor-entry-package, supervisor-handoff and companion test files passed 22/22 after correcting a generated test fixture's object-literal syntax. The actual child-process fixture observed one launch, a live diagnostic-only parent, private status, preserved history bytes and clean monitor exit. The roadmap integrity check passed (61 workstreams, 1,169 preserved fragments). No production launch configuration, release, owner control, pairing, cloud schema or Windows installation was modified in this source change.

**Next:** Qualify a general signed Mac recovery path that supports the consumed operator repair, retained sequence watermark and missing custody without assuming a clean previous shutdown. Reconcile or explicitly preserve unresolved outcomes; do not mark old operations complete or replay them without evidence. Existing cold recovery rejects the present state and cannot be run unchanged. Verify the actual signed source and installed runtime on the Mac, then return to MRO adoption and the narrow durable result-delivery/independent transport work in PC-REL-001. Do not call the Mac repaired from this source-only containment patch.

## 11. Consumed Mac repair predecessor and remaining unknown outcomes — November 29 continuation

**Reproduced defect:** The existing signed Mac cold-repair procedure rejected a previously consumed sequence-13 operator repair with a later sequence-14 high-water mark before reaching the native/history proof. Its CLI also tried to load the current signed launcher directory's nonexistent .env instead of the original pinned private configuration. The actual Mac retains the first repair's exact target plist and signed source ff676a0. The four unknown dispatch rows contain neither a recoverable request ID nor a result digest; a bounded exact UUID/hash search of ten local agent log/journal files found no match. The previous cloud receipt query returned no matching retained rows.

**Correction:** A later cold repair of this known, consumed seq13 predecessor now requires one matching private historical repair record, the exact signed predecessor and target digest, matching launcher bytes and original environment pin, and a strictly newer single-device signed release above the retained watermark. The normal historical seq13-to-14 path remains supported. The CLI reads the existing private LaunchAgent configuration pin and checks it against the repair's verified inherited environment; it does not create or replace that configuration. Commit/rollback history, signatures, anti-downgrade watermark, process proof, owner control and uncertain-outcome checks remain binding. The read-only predecessor probe verifies the signed selected tree and native pins without claiming execution readiness. This is support for the demonstrated consumed predecessor, not a universal cold-recovery protocol for every future source.

**Real Mac readback:** The new predecessor probe returned source ff676a0d43bfcb731d00ecf7645c311cf4fb1643, selectedSequence 13, highestSequence 14, consumedOperatorMarker true, environmentPinVerified true and signedTreeVerified true. Terminal reported no busy tabs and only its idle login shell; it was quit normally, not force-killed. The existing historical verifier then passed all 9,178 idempotency rows, 85 tasks (10 preserved frozen), and 28 documents (two preserved frozen). Strict cold readiness now refuses MAC_REPAIR_RPC_UNCONFIRMED. Additional bounded inventory observed 33 closed managed-browser sessions, no pending browser actions/downloads, 47 terminal-state downloads, 12 completed routine runs and no maintenance/admin/native-request/process-launch records. These inventories are not a substitute for the final native cold-boundary proof. The live release channel and all four unknown dispatch rows still match the original recovery backup byte-for-byte.

**Validation:** The new fixture first reproduced MAC_REPAIR_TARGET_INVALID before the uncertain-history gate. On the corrected source, 26/26 Mac recovery, historical readiness, monitor and supervisor tests passed under Node v24.22.2, including refusal with uncertain history, exact consumed-marker validation, rejection of wrong environment and old sequence, disposable signed recovery and rollback retaining sequence 15. Roadmap integrity passed; no installed signed recovery release, signing operation, pairing change or production state mutation was performed. The LaunchAgent remains unloaded and Desktop Commander remains available.

**Next:** Establish an explicit, supported disposition for old irrecoverably unknown operations without ever recording them as successful or making them replayable. Do not relax the existing strict history gate by hand, fabricate a receipt, or infer effect completion from expired cloud records. A qualified recovery design should preserve the immutable unknown outcomes and distinguish past effect uncertainty from active resource custody, then qualify the exact signed recovery and installed command path before resuming production operation. Continue the separate cloud-dependency work without introducing a new permanent approval ceremony for routine commands.

## 12. Exact signed disposition of historical unknown Mac dispatches — November 29 continuation

The Mac cold-readiness read-only preflight now passed with 3,346 dispatch rows (four old unknown outcomes), 33 closed browser receipts and 47 terminal downloads. This does not prove those four effects completed or identify any external effects they may have produced. The source change introduces an exact-device, publisher-signed historical disposition, bound to the canonical SHA-256 of the specific original dispatch-row bytes by a targeted-v1-mac-unknown release ID. It preserves the four rows as unknown, does not fabricate a clean custody or result receipt, does not permit their old IDs to be replayed, and does not absorb future or changed uncertainty. The normal cold authority, owner controls, native process/resource proof, signed tree, prior configuration and high-water checks are retained. Ordinary restart still requires valid current custody. The prior signed disposition is independently verified on startup; the original unknown rows remain the replay fences. A native disposable Mac bridge fixture rejected both historical cloud and local request IDs and executed a new independent file operation, retaining the original row bytes. The candidate is not yet installed. The actual cold commit and publication require the exact qualified signed artifact and final native boundary checks.

## 14. Result acknowledgement reliability — November 29 continuation

All three enrolled physical devices returned fresh successful system.health calls through the normal Personal Commands path (Mac 9850e6d, GK 8aee0a9, MRO ff676a0, Full Control). The earlier GK DEVICE_UNKNOWN was a transcription error in the device ID used by the caller, not a demonstrated cloud routing defect. All three exact device capability lookups succeeded. Explicit fixed Mesh identity probes for both Windows devices returned MESH_RECOVERY_NOT_CONFIGURED. No alternate relay configuration or credentials were changed. The Mac Accessibility permission approved by the owner allowed Chrome discovery to complete, with no Chrome windows open; actual GUI clicks and graceful restart are not qualified. Ten historic terminal-unconfirmed records still defer its retirement; the healthy Mac remains running.

**Reproduced gap:** An exact result committed by the existing PostgreSQL dispatcher loses its acknowledgement if the response is interrupted. A repeated completion was rejected as DEVICE_RESULT_STALE even when the same device, session, request and output were presented. The existing worker persists outcome hashes and blocks command replay, but does not durably preserve a full result body for retransmission after process loss.

**Narrow source correction:** Add a private request completion hash. Accept an identical already-committed result only for its exact authenticated device, current session and request; duplicate acknowledgements do not rewrite the row, extend retention, restore acknowledged/cleared output, or resurrect unknown/expired work. Legacy completed rows lacking a hash are not inferred to be confirmed. ConnectionStore.complete retries only the same captured completion once on a database timeout/unavailability. Submit, poll and native execution are never retried by this change. This addresses relay-to-database acknowledgement loss, not every device-to-relay interruption or local outbox/restart recovery.

**Validation and release boundary:** The exact live dispatcher SHA-256 (read-only provider query) matched the pre-change PostgreSQL 17 fixture, 978de90a7900fe9fb6c96edead1dea46f9ae6879671c2bb69c9fd40b601a2138. The reviewed new dispatcher hash is 07b7e20592ac1ea525abee6aec244242fd0e3a6275c00f3dbc9457f42dbcb6e2. A source-guarded forward migration and rollback were tested on a disposable cluster; rollback retains completion hashes. The fault test reproduced a response dropped after the actual database commit, then passed with the correction, including no request-row rewrite, changed result/session/device/token rejection, cleared result preservation, deadline and migration/rollback checks. Combined result, store, admin-ticket and poll regressions passed 23/23; roadmap integrity passed after restoring missing sparse-checkout source paths. No production migration, deploy or installed agent change was performed. Apply the exact guarded migration under a bounded lock/statement timeout only after final production baseline review, then release and verify the relay change. Preserve unrelated rental migrations and do not run a broad database push. Durable local result delivery, native restart identity/custody and independent connectivity remain open.

## 15. Live result acknowledgement rollout and device transport retry — November 29 continuation

**Production:** PR 148 merged at 0e143471cd584ed2be2a7c7ac2ab3a5ee2b0a454. The exact pre-change dispatcher hash matched production. A first guarded transaction refused PC_CONNECTION_BUSY without changing the schema. A disposable native PostgreSQL upgrade then proved preservation of existing queued, dispatched and legacy completed rows, in-flight completion, queued dispatch, duplicate ACK and legacy no-hash refusal. The additive online-compatible transaction applied with a 1500ms lock timeout and 10s statement timeout; readback verified dispatcher 07b7e20592ac1ea525abee6aec244242fd0e3a6275c00f3dbc9457f42dbcb6e2, result_sha256 text column, and all four enrollments. Only history version 20261129200332 was recorded/read back. All seven hosted workflow failures were billing runner-start refusals, not executed test failures. Local 23/23 tests and the online-compatibility fixture passed. Vercel preview passed, production alias returned READY at deployment dpl_ESZHE2kohb3J5bj3sMThG5Y8mnV8 and exact merge source. Three fresh system.health calls (request UUIDs f6a471ed-a0b6-4efc-b26e-4a81e5426203 through 6205) completed on GK, Mac and MRO in Full Control, and the three actual database completion hashes matched the stored results. No installed agent was restarted. No production fault injection was performed.

**Device source correction:** DeviceWorker captures the already-produced sanitized result body and retries one exact result upload after a recognized transient delivery error, only during the same valid session and request lifetime, with unchanged device, endpoint and credential identity. A changed session, stop, terminal/auth/stale refusal or exhausted retry does not acquire new execution authority; uncertainty remains in the existing replay fence. The retry requires an explicit accepted receipt. This complements the deployed DB retry, does not rerun native effects or change command submission/polling, and does not yet provide a durable outbox across worker death. The red fixture reproduced ECONNRESET after one native write; the corrected fixture verified the same body twice despite attempted fixture-side mutation, one effect, one confirmed delivery. Refusal tests and existing concurrency, recovery, startup, runtime-bridge and hosted restart tests passed on Mac: 61 passed, 0 failed, 3 Windows-only skips (64 total). Signed installed delivery and native Windows checks remain pending.

**Independent recovery:** Pinned Mac-to-MRO Tailscale SSH hostname probes succeeded twice in this session. Vercel connector env-list lacked scope; the provider's supported CLI listed production metadata only, confirming Mesh relay variables exist but diagnostic operator variables are absent. Fixed diagnostic returns MESH_RECOVERY_NOT_CONFIGURED; actual Mesh RPC system.info probes to both Windows devices returned MESH_NODE_CHECK_TIMEOUT. The configured Mesh node-check route is unavailable; credential values were not retrieved or changed. No blind retry, server recreation or new spending.

**Mac lifecycle:** Mac remains running source 9850e6d, ordinary execution and Accessibility previously verified, four unknown dispatch rows retained. Ten historical Terminal receipt rows still prevent live retirement (three failed_or_uncertain, three legacy completed without execution outcome, four completed with pending unknown outcome). Terminal itself was absent; that is not proof that every historical external effect completed. The current launcher is Node Foundation Developer ID signed with a stable designated requirement, but the cold repair changed its absolute path. The retained native AX helper is ad hoc signed. Apple TN3127 (https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements) explains privacy identity across updates. Prefer retaining the existing verified outer supervisor launcher path across normal handoffs and qualify stable application identity before additional cold relocation; no TCC manipulation, certificate changes or new launcher installation. GK remains busy with active process/browser resources; MRO readiness unknown/busy with browser/download/history blockers. Do not force retirement. Next: native Windows delivery regression and signed fleet delivery when safely ready; durable local outbox and bounded verified Mac retirement proof; qualify independent authenticated recovery route without new relay dependencies or removing owner controls.

## 16. Owner correction — retired DigitalOcean Mesh infrastructure

The owner confirmed on November 29 that all former DigitalOcean servers were deleted and Mesh is dead. This supersedes the operational assumption that the existing Mesh environment can be repaired through credentials or node mappings. The observed MESH_NODE_CHECK_TIMEOUT is consistent with the retired backend; no independent inventory of deleted cloud resources was performed. Do not count Mesh as an available recovery path, retry its obsolete nodes, recreate DigitalOcean servers, or purchase replacement hosting as a default reliability step. Preserve optional Mesh source and historical evidence; separately qualify any future cleanup of the inactive configuration without affecting the working primary connection.

For PC-REL-001, prioritize the existing Tailscale recovery network and Desktop Commander as an independent emergency tool where connected. Pinned Mac-to-MRO SSH succeeded earlier but has also timed out, and Desktop Commander availability varies by device; these are partial recovery paths, not established automatic failover. Tailscale alone does not give a cloud-hosted ChatGPT MCP connector access to the private network. Qualify a supported, authenticated independent Personal Commands ingress through existing infrastructure, maintaining device binding, fresh owner controls and replay protection. Keep local execution independent of cloud availability; retain Supabase authentication. Do not add another mandatory cloud server dependency. No production settings, infrastructure or credentials were changed in response to this correction.

Native Windows follow-up for the unchanged device result retry code at source 5dfbbe23ae411c6550729b7a24edf25b5f5445de: GK ran six targeted delivery/recovery tests successfully, zero failed or skipped. PR 149 contains the evidence; signed installation is pending. This documentation-only follow-up does not change the tested runtime source.

## 17. Local attachment to the existing Mac executor — November 29 continuation

PR 149 merged at 74de2c19c9af5b85817ecb59f5962474c3d50794. Its runtime code is unchanged from the source qualified on Mac and GK; the follow-up recorded the retired DigitalOcean Mesh infrastructure. Signed installation remains pending; no installed device was restarted.

**Independent ingress:** The installed Mac HTTP service listens only on 127.0.0.1:8790. Its previous companion archive lacked the existing local MCP client/proxy scripts. The existing source one-shot client successfully returned live system.health using the native user's existing Keychain-backed authentication, directly against the loopback server. The new explicit Mac-only CLI attach and attach-config reuse this same service rather than starting a second executor. Preserve standalone local/client-config semantics. Managed development launcher attach-config references the stable launcher. Ship the two bounded local client scripts, not credentials or setup tools. The stdio proxy validates the loopback URL before reading the existing credential, uses direct numeric-loopback HTTP without redirects or the environment proxy, bounds responses, and never automatically resends an uncertain effect. The one-shot helper rejects redirects. No listener, credentials, owner controls, or endpoint policy were altered. This is a local authorized-client attachment, not a public endpoint, a phone-to-tailnet bridge, or automatic alternate cloud transport.

**Acceptance:** The actual source attach CLI completed MCP initialization and system.health against the live installed Mac, returning Full Control, runtime source 9850e6d5a3b671c9de063d244ee1c8944984544c and PID 55739 (existing supervisor PID 55726). No second runtime or Supabase command dispatch was used for this request. The primary cloud route remained healthy during the observation; do not claim an installed production outage drill. Native Mac Node 24.22.2 passed 13/13 focused loopback, package, signed supervisor and managed installation checks, zero failed/skipped; roadmap integrity passed. Retained previously qualified native build inputs were used only in the isolated source fixture. Tested package is not a published fleet release.

**Recovery network:** Mac-to-MRO pinned SSH again returned DESKTOP-MROET3A. Mac and GK reported Tailscale Running with the other peers online; GK sshd was Running/Automatic. Mac had no TCP 22 listener, and GK's old local Mesh listener is not evidence of usable Mesh infrastructure. Do not expose the local MCP token or switch on a new public ingress. Existing OS-authenticated SSH is a separate owner recovery path, not native PC command acceptance. Next: qualify a Windows-local authenticated attachment to the existing runtime (without introducing a second executor or extracting device credentials), qualify private-network access with an explicitly supported authorized client path, and continue durable local outbox and lifecycle fixes. Preserve existing Stop, Private, ownership, native permission and replay boundaries.

## 18. Windows local attachment source checkpoint — November 29 continuation

PR 150 merged at fda797f920430b07e682835ecd34ef252442e160; installed Mac service remains unchanged. Windows attachment now reuses the signed installed host, existing native policy/IPC runtime and ClientRegistry. It binds IPv4 loopback only and uses one separate local AI credential protected by Windows CurrentUser DPAPI, never the enrollment/device credential. The installed host enrolls only an absent client and absent credential file under held native authority; existing, revoked, incomplete or mismatched enrollment fails closed. No automatic replacement or revival. The client proves server identity and signs exact JSON request bytes using a one-time bounded challenge; no bearer leaves the local client, and consumed/expired challenges are rejected. The host internally passes authenticated requests to the existing MCP handler and still enforces current registry generation, Stop, Private, scope and native permissions. Optional attach startup failure does not terminate the cloud worker. Ingress participates in supervisor retirement/handoff. Windows attach-config points at the shipped executable/CLI and attach reuses the existing Windows state-directory convention. No public HTTP ingress, cloud credential changes, server spending or live installed endpoint changes. A pre-existing incomplete local enrollment needs supported reconciliation rather than silent regeneration.

Mac host/loopback/catalog regressions passed 19, failed 0, skipped 1 Windows-only (including exact signed local request, real fixture file effect, duplicate/altered request rejection, Stop and revocation preservation, and listener collision isolation). Mac tests use a synthetic credential codec in a disposable profile. Native Windows CurrentUser DPAPI and installed-host fixture qualification are next. A source checkpoint does not install or prove the current production Windows listener. Full durable outbox/restart and direct authenticated Tailscale ingress remain open; retired Mesh infrastructure must not be restored as a prerequisite.
