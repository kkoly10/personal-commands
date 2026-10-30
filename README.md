# Personal Commands

## Development status — owner confirmed October 26, 2026

**Personal Commands has no customers.** This is an owner-operated development and testing project. The enrolled computers and cloud development worker are test/development resources, not an existing customer fleet. Do not describe hypothetical customer disruption as an existing constraint or postpone authorized experiments on that basis. Preserve the owner's actual work, credentials, device permissions and recovery paths.

The immediate update goal is **one approved release for all eligible agents on the owner's account**, with non-interrupting receipt/staging and locally coordinated activation. Prototype and test busy agents, connection continuity, competing work, failure and recovery before enabling automatic rollout. Distribution to unrelated accounts is a later phase, not part of the current test audience. A source commit, prototype pass or published offer is not proof an installed agent has updated.

See [account-update architecture and prototype](docs/ACCOUNT-UPDATES-PROTOTYPE-2026-10-26.md).

A personal-first workspace for **Mac and Windows, direct human control, optional AI clients and deterministic automation**.

## Web interface

Personal Commands includes a responsive web app/PWA. Open the public page, then **Open workspace** to select a computer, browse folders, preview files, run commands or use its current native tools without an AI chat.

![Personal Commands web workspace with connected Mac and Windows computers](cloud/connection/public/media/workspace.jpg)

- [Open the website](https://personal-commands-connection.vercel.app/)
- [Open the workspace](https://personal-commands-connection.vercel.app/app/)
- [Open the live browser](https://personal-commands-connection.vercel.app/browser) using the existing workspace session
- [Watch the real product walkthrough](https://personal-commands-connection.vercel.app/media/files-walkthrough.mp4)
- [UI source](cloud/connection/public/app/) · [Public page](cloud/connection/public/index.html) · [Setup and development](cloud/connection/README.md)

The interface connects to the existing personal owner workspace. New-customer signup and a fresh Mac installer remain unfinished. The video uses real application captures, encoded on the Mac. Current implementation and acceptance: [usability report](docs/WEBAPP-USABILITY-2026-10-23.md).

The development browser interface offers explicit local Mac/Windows or DigitalOcean execution with a live viewport, **Take control** and **Return to agent**. All three executors have now passed an [actual ChatGPT desktop-web trial](docs/CHATGPT-BROWSER-ACCEPTANCE-2026-10-24.md): live rendering, human input, handback and switching back to the same cloud session. The cloud form's human save and ChatGPT continuation were independently read back. After a connection update, use ChatGPT's **Refresh tools** and start a fresh chat. Cloud profiles have separate logins; recovery stays on the same device and does not replay website actions. `/mcp/browser` exposes the specialist tools and MCP Apps resource. Physical mobile, Claude, commercial capacity and the broader [browser gates](docs/BROWSER-CLOUD-RESUME-2026-10-23.md) remain open.

Run locally from the repository root on the enrolled Windows computer:

```powershell
npm ci --ignore-scripts --prefix cloud/connection
npm run build --prefix cloud/connection
npm test --prefix cloud/connection
node cloud/connection/scripts/web-dev.mjs --live
```

Open `http://127.0.0.1:4319/app/`. The live developer server reads the existing enrolled connection in memory; follow the setup guide for other computers. The web application is in `cloud/connection/`; desktop implementations are in `agent/` and `mac-helper/`.

## Verification policy

Run applicable builds, tests and native acceptance **locally on Windows and Mac**. The owner explicitly requires local verification; never depend on or wait for GitHub-hosted CI to establish readiness. Record the source, platform, actual results and explicit skips. Existing workflow files and historical CI records do not replace local evidence.

## Continue here

- [Start here](START_HERE_FOR_CODEX.md)
- [ACTIVE: Command-functionality roadmap](docs/COMMAND-QUALITY-MASTER-ROADMAP-2026-10-16.md)
- [Live command/tool acceptance matrix](docs/TOOL-QUALIFICATION-MATRIX-2026-10-16.json)
- [All-branch reconciliation](docs/evidence/2026-10-16/branch-reconciliation.json)
- [Original eight execution gates](docs/ROADMAP-REALIGNMENT-2026-10-15.md)
- [Feature status / missing work](docs/ROADMAP-STATUS.json)
- [Original requirements retained](docs/ROADMAP-TRACEABILITY.json)
- [Foundational quality and open defects](docs/FOUNDATIONAL-QUALITY-REVIEW-2026-10-15.md)
- [Scope-change records](docs/SCOPE-CHANGE-REGISTER.json)
- [Serial adversarial review](docs/SERIAL-ADVERSARIAL-REVIEW-PROTOCOL.md)
- [October 28: authenticated Mac Chrome discovery and navigation](docs/MAC-CHROME-INSTANCE-ROUTING-2026-10-28.md)
- [October 28: installed Windows signed-administrator verification](docs/SIGNED-ADMIN-CLIENT-BINDING-2026-10-28.md)
- [October 28: Mac browser-preserving updates and HTTP shutdown](docs/MAC-BROWSER-UPDATE-PRESERVATION-2026-10-28.md)
- [October 28: browser actionability under slow authorization](docs/BROWSER-ACTIONABILITY-GUARD-LATENCY-2026-10-28.md)

## Latest private engineering — October 28

Mac release `72479b0` is installed and qualified locally: all five Chrome roots were preserved, the authenticated profile recovered after an ordinary update, and an agent click opened the actual Vercel project with independent account/URL verification. The full Mac suite passed 1,181 tests with 209 declared prerequisite skips and zero failures. See the October 28 reports above for native Apple Event, Safari, Accessibility and broader acceptance limits.

Windows 10 runs the separately published `95cfa312` repair over its existing Mesh source. Its 1,138 passing tests / 163 explicit skips and real cloud-signed High-integrity read-only command verify the signed-client repair; they do not claim the later Mac/browser additions were installed on Windows. The existing matching signer is saved as a Sensitive Production Vercel variable.

## Historical private engineering — October 21

The [parity closure plan](docs/PARITY-CLOSURE-PLAN-2026-10-21.md) and
[execution report](docs/PARITY-CLOSURE-EXECUTION-2026-10-21.md) distinguish source
checks, native application observations and installed capabilities. Public
release remains deferred; source work does not update a desktop or plugin.
The [private installation record](docs/PRIVATE-INSTALL-2026-10-21.md) tracks the
authorized Mac/Windows update, real Office outcomes and remaining qualification
limits separately from the earlier source checkpoint.

## Historical installed observation — October 16

Personal Commands Mac is installed, reachable from ChatGPT, and runs persistent Full Control under the owner's selected consent. The latest verified installed release is 8327d31, with bounded native command recovery; rollback 344d078 verified. The existing private ChatGPT plugin displays version 1.0.1.

The earlier saved QA batch recorded 104 tool calls with 98 positive responses, including four then-missing client bindings. Since that historical baseline, the agent has grown to **109 operational tools plus agent.capabilities, all visible in the current ChatGPT connection**. The current installed release is a59b22a6. TikTok sign-out and email/password login, iMessage self-delivery, and a cold Messages launch are verified live; those do not imply 100% overall tool qualification.

The localhost HTTP probe is installed but not callable through this client until tool discovery is refreshed. Historical 126/159/321-test baselines are not a substitute for the updated 330-test source suite or for genuine 100-task end-to-end acceptance. Browser tab restoration after crash remains unproven. Approval-feature expansion is deferred.

## Operating principles

Whole-home access covers future projects. Prefer verified semantic/API actions. Routine personal work should not require repeated commercial approvals. Private Human, emergency stop and legitimate third-party authentication remain authoritative. No secret disclosure, no silent recording, no security-sandbox claims for unrestricted host execution.

From agent/, use npm ci --ignore-scripts, npm test, npm run roadmap:check and the documented platform checks. Native checks require a correctly built helper. Installation is a separate authorized rollout with rollback and recovery tests—not an automatic consequence of tests passing.

### Latest operational additions (October 16)

Apple Mail can send real plain and attached messages through the Mac agent, with owner Gmail receipt independently verified. The installed ChatGPT/Codex desktop app can open an existing conversation through its command palette. macOS Messages supports real self-addressed iMessage sends; all four messages.open/status/prepare/send commands are installed and callable in ChatGPT, and messages.open passed a real cold-start recovery test. See docs/evidence/2026-10-16/communications-desktop-qa.json. These are verified slices, not 100% qualification of all tools.
