# Agent-first acceptance — October 24, 2026

The representative Windows engineering/browser task **passed with recovery**, including an emulated operator handoff. Mac comparison checks and the real hosted preview also passed. **Overall product acceptance remains OPEN.** The source-output fidelity qualifier still fails, one preliminary input stall has no proven cause, and this exercise does not qualify the physical ChatGPT iPhone application or real provider authentication.

The owner supplied the end-to-end acceptance screenshot, requested a small app on a spare branch, then explicitly selected iPhone emulation and said they were not monitoring. There were zero physical operator interactions. The primary Codex agent drove Personal Commands; a WebKit touch runner acted as the optional operator through a standard SDK AppBridge test host.

## Source and scope

- Branch: qa/agent-first-acceptance-20261024, kept separate from main.
- Base: 66c38634587314f36c93ee0d08cdc9ed5d7b328e.
- Application checkpoint: d9aac9b9e7953b6224d5c752dad6212ace6c1446.
- Frozen application/operator candidate: b266ed952a4781fa866f3acc2ab9705138306724. Later reporting changes do not alter its executable code.
- SCOPE-043; original FS-0..FS-9, G2, 100-task and commercial gates retain their earlier statuses.
- [Machine-readable acceptance](evidence/2026-10-24/agent-first/acceptance.json), [tool receipt index](evidence/2026-10-24/agent-first/tool-receipts.ndjson), [artifact hashes](evidence/2026-10-24/agent-first/manifest.json).
- The production connection/UI and installed native runtimes were not updated. No GitHub-hosted CI was used.

The runnable fixture is [Release Board](../agent/acceptance/release-board/README.md): responsive frontend, Node HTTP API and real SQLite persistence, with synthetic login, priority selection, work-item editing, release verification, CSV export and deliberate post-commit response loss. It adds no product approval system.

## One task, checked through the whole chain

| Acceptance step | Observed result |
| --- | --- |
| Choose the right computer | Exact Windows/Mac device and browser IDs used. Stale and cross-device references were rejected without a write. |
| Perform development | Connected Windows filesystem/process/Git tools created the app, ran a meaningful failing test, repaired it, built it, committed and pushed the spare branch. |
| Challenge the implementation | Blank-title validation failed 17/18, then passed after repair. A new chunk-split UTF-8 attack failed 19/20 with corrupted café; buffering before decoding repaired it. Final fixture checks pass 20/20. |
| Agent controls the browser | The agent signed in with supplied demo credentials, navigated, typed Unicode, clicked, selected priority and updated work without physical help. A fresh browser's sign-in requirement was detected and handled autonomously. |
| Resolve an uncertain save | The server committed and dropped its response. Chrome repeated the same HTTP operation; one record was retained. Native operation replay also returned replayed=true. |
| Optional operator takes over | WebKit 26.6, iPhone 13 touch, 390×844, connected through the actual Internet relay to the actual Windows browser. The challenge field was pre-focused by the agent. |
| Viewer closes/reconnects | The real operator page was closed while offline. Native lease epoch advanced, human ownership remained, and agent input was denied. Reconnection retained the same session and browser PID. |
| Hand back and resume | The frozen run delivered one text input and one Enter, accepted one host continuation and returned native control to the agent. The primary agent inspected the same browser before continuing. |
| Avoid duplicate effects | The original task saved exactly two work items and one release. Its final native operation replay did not save another release. After a browser restart, the agent recognized that completed release and did not click Save again. |
| Verify independently | HTTP readback and direct SQLite reads agreed on the saved items, versions and release IDs. Input-delivery receipts were not used as proof of website success. |
| Restart and artifacts | Owned app-server restarts on Windows and Mac retained data and authentication in the same browser. Mac CSV download completed, was read by the artifact tool and had a verified SHA-256. |
| Use a real hosted app | Windows drove the HTTPS preview on the existing VM, the emulated operator completed its owned-site challenge, and the same agent created one release. Public HTTP and an independent read-only SSH/SQLite query agreed. |

The in-app challenge uses public fixture data. It is not Google/GitHub MFA or a CAPTCHA, and its event name human_verification does not establish a physical person's identity. The Mac comparison used the supplied fixture code directly as an agent action.

The AppBridge host is emulated. It accepted the continuation, and the primary agent then resumed using the same native session. This full task was not run in the actual ChatGPT iOS client. Earlier real ChatGPT tests remain historical evidence, not a substitute for that missing qualification.

## Local verification

| Environment | Application source | Passed / total | Failed / skipped |
| --- | --- | --- | --- |
| Windows / Node 24.15 | frozen b266ed9 | 20 / 20 | 0 / 0 |
| Mac / Node 26.7 | frozen b266ed9 | 20 / 20 | 0 / 0 |
| Linux / Node 24.15, pc-browser user | d9aac9b, same executable hashes | 20 / 20 | 0 / 0 |

Windows and Mac builds match for server, HTML and package. All six operator/probe scripts passed syntax checks on both computers. These are fixture checks, not a claim that every original native or connection suite was rerun. One task plus comparison cases is not a 95% reliability result.

The frozen phone run observed 233 real frames, one actual socket disposal, no page errors and one continuation. Text and Enter were independently acknowledged. The address, draft, Send and Done fit above the simulated composer and below the top safe area. Secondary controls were reachable by scrolling their own container.

## Findings and review of the findings

- **AF-01 — OPEN: source-output fidelity.** The existing output filter replaced ordinary source expressions with REDACTED, without an explicit transformation flag. A naive Mac copy failed syntax and build hashes. Native Git staging of the exact commit repaired the task, preserving the filter. The separate [qualification](evidence/2026-10-24/agent-first/source-fidelity.json) still exits 1. Do not treat transformed text as an exact source transfer.
- **AF-02 — OPEN for reliability tracking.** One preliminary WebKit run timed out on Enter after text had reached the field. Its cause is unproven. The agent inspected the field and resumed without retyping. A clean working-tree repeat and the frozen full repeat passed. Those successes do not erase the earlier stall.
- **AF-03 — unqualified boundaries.** Physical ChatGPT iPhone behavior, the iOS keyboard, real provider authentication, customer isolation and commercial soak remain open.
- **AF-04 — development cloud capacity.** A second managed cloud session correctly returned BROWSER_SESSION_CAPACITY. The existing owner session was in an authentication flow and was preserved, including its URL, PID and controller. The hosted app was tested from Windows; a separate managed cloud-browser run was not completed.
- **AF-05 — visual signal retained.** One screenshot appeared to lose navigation after More keys. Repeated geometry and focused screenshots kept the address at y=141, height 44. Scrolling exposed the lower buttons. A consistent CSS failure was not reproduced; no speculative production CSS change was made.

Test-infrastructure failures are kept separate: an unconfigured loopback port was rejected, a check incorrectly expected Connected while the human-owned UI said You have control, an empty draft correctly disabled Clear, and a probe initially closed before handback acknowledgement. The corrected probes use an already approved origin, valid preconditions and explicit handback acknowledgement. Oversized evidence writes were rejected before execution and then staged in bounded chunks.

## Inspect and cleanup

[Hosted demo](https://pc-browser-dev-142-93-12-231.sslip.io/acceptance/release-board/) uses the public fixture login engineer@example.test / pc-demo-only-2026. Its verified release ID is dc12a57d-c740-484e-8c06-bfe3ea2894c7. The app stays on the existing approved $18/month development VM for inspection; there are no new paid resources or add-ons. It is a development fixture, not production hosting.

The owned Windows/Mac browser sessions, local app servers and operator hosts were stopped and read back. Source, Git history, synthetic databases and evidence were preserved. The original owner profiles, active cloud authentication, native Full/privacy/Stop preferences, production connection, GitHub main and development VM were preserved.

![Actual agent-owned browser viewed through the emulated phone host](evidence/2026-10-24/agent-first/agent-view.png)
