# Personal Commands — Personal-First Product Roadmap

> **October 30 path scope:** This roadmap governs personal-owner utility and the standalone Personal Commands Personal product, not Kocre IT's independent first-customer activation or the centralized AI Technician. See [the shared-core/two-path product architecture](PRODUCT-ARCHITECTURE-TWO-PATHS.md). Here, “commercial work deferred” refers to broad standalone Personal Commands commercialization, **not** Kocre's separately authorized MSP service.

> **Roadmap authority — 2026-10-15:** The ten original pillars below remain committed. New coordination/workflow slices do not complete or replace them. See [current gates](ROADMAP-REALIGNMENT-2026-10-15.md) and [status](ROADMAP-STATUS.json).

Date: 2026-10-16 (priority refreshed; all original ten capability pillars retained)
Status: **real command functionality first; new approval feature work deferred**

**October 20 browser-session scope:** [TinyFish research and browser experience](BROWSER-SESSIONS-AND-TINYFISH-2026-10-20.md) makes SCOPE-025 explicit: named browser sessions, reusable sign-in profiles, page-native controls, a live sign-in/viewer continuation path, actual ChatGPT/Claude acceptance and optional independent cloud-browser execution. Existing Mac/Windows browser control is the foundation; the new session/cloud experience is planned, not installed. All original pillars and gates remain retained.

**October 21 owner decision:** [One interactive browser, local and cloud execution](INTERACTIVE-BROWSER-ARCHITECTURE-2026-10-21.md) expands SCOPE-025 to an in-chat interactive panel, local Mac/Windows streaming/input, independent cloud execution, specialized durable browser work and automatic recovery for eligible tasks. [Multilingual research and sources](INTERACTIVE-BROWSER-SOURCES-2026-10-21.md) record the regional survey and remaining uncertainties. BROWSE-00..08 are planned; no new browser runtime or provider deployment is claimed. Existing Full/privacy/stop and exact device routing remain authoritative; no new mandatory approval matrix is introduced.

**October 21 hosting preference:** The owner selected self-hosting for a mostly US/Canada audience. [Hetzner versus DigitalOcean and capacity planning](SELF-HOSTED-BROWSER-CAPACITY-2026-10-21.md) recommends a Hetzner Ashburn pilot with n.eko/Chromium, with DigitalOcean as the Toronto/network alternative. It records current public prices, watched-hours/peak-concurrency calculations and worker/relay failure qualification. This supersedes the earlier managed-browser preference within SCOPE-025; all browser phases remain planned and no hosting was provisioned.

**October 21 development budget correction:** The owner requires development hosting under $20/month with no customers. The hosting supplement now recommends existing local computers followed by one shared-CPU Hetzner CX33 in Europe at $10.59/month including IPv4 before tax/extras, subject to stock and live testing. This supersedes the Ashburn dedicated-CPU recommendation for development. North American latency and production fleet sizing remain later qualification work; no server was purchased.

**Active command-quality plan:** [Master command roadmap](COMMAND-QUALITY-MASTER-ROADMAP-2026-10-16.md), [per-tool live matrix](TOOL-QUALIFICATION-MATRIX-2026-10-16.json), [Git branch reconciliation](evidence/2026-10-16/branch-reconciliation.json), and [structured status](ROADMAP-STATUS.json). The installed Full mode already works. Do not create new local attendance requirements or a new permission control plane before verifying that routine tools operate correctly end to end. Keep already-installed safety boundaries.

## Decision

Personal Commands will be developed **personal-first** before commercial product expansion.

The immediate objective is not to build every enterprise policy, commercial admin surface, billing system, or organization feature. The objective is to make Komlan's own agent exceptionally capable, reliable, low-friction, and trustworthy enough to become the primary computer-operating assistant used to work on other projects.

Commercialization remains a later layer built on top of proven personal capability.

## Phone-first owner experience (October 16 correction)

The owner's **iPhone and ChatGPT are the normal control surface; the Mac is the unattended executor**. Existing Full Control is persistent. Normal source editing, tests, browser, Git and verified development-target operations must not generate new physical-Mac approval prerequisites. Reserve Mac-local interaction for initial operating-system permissions and true device/connection emergencies. Exceptional owner approvals must be implemented through independently authenticated phone credentials, not a model-asserted chat approval. See PHONE-FIRST-OPERATING-CONTRACT-2026-10-16.md.

## Product thesis

If the personal agent can reliably operate a real owner's computer across development, browser, communication, files, applications, authentication handoffs, remote access, and long-running workflows, then it becomes the tool that helps build, test, operate, and improve the rest of the portfolio.

Personal Commands should first become a **force multiplier**.

## Personal-owner operating policy

Komlan's installation is a trusted-owner environment.

Normal state:
- persistent Full / Trusted Owner;
- no mandatory timeout;
- minimal approval friction;
- normal development and ordinary communication workflows execute automatically;
- ASK is reserved for exceptional/high-impact actions;
- BLOCK/HUMAN_HANDOFF remains for hard-danger or provider-owned human authentication boundaries;
- Private Human and kill switch always override Full.

Commercial approval matrices are not forced onto this personal installation.

## Personal Assistant 1.0 capability pillars

### 1. Connection and recovery
- Secure MCP Tunnel is persistent.
- LaunchAgent restart recovery.
- actual reboot/login persistence test.
- connection health diagnostics.
- automatic reconnect.
- one-command/local recovery path.
- no dependency on Remote Desktop Commander.

### 2. Computer understanding
- reliable screen capture.
- Accessibility/UI inspection.
- browser tabs, URLs, navigation.
- app inventory/state.
- processes, storage, battery, volumes.
- filesystem search/read.
- active-window and task context.
- sensitive-surface detection/redaction.

### 3. Computer action
- files/directories.
- terminal/processes.
- Git.
- browser/UI.
- downloads.
- app install/update.
- Finder.
- notifications.
- clipboard where appropriate.
- system settings.
- email.
- FaceTime/calls.
- credential fill without secret disclosure.

### 4. Full-stack development
The agent should independently:
- inspect repositories;
- edit code;
- run lint/typecheck/tests/builds;
- start/stop local services;
- inspect logs;
- use Git branches/commits/push according to owner policy;
- use Supabase/Vercel/Stripe/browser tools where available;
- recover from common development failures;
- preserve checkpoints;
- avoid unnecessary deployments/build churn.

### 5. Authentication and human handoff
- password broker via Keychain and verified origin.
- passkey detection.
- QR/passkey human handoff.
- push-MFA handoff.
- TOTP broker later if useful.
- Personal Commands remote phone approval later.
- never reveal passwords/keys to the AI.
- never attempt to fake biometric authentication.

### 6. Low-friction autonomy
- persistent Full/Trusted Owner.
- standing personal policy.
- task-level delegation for batches.
- risk-based ALLOW / ASK / BLOCK / HUMAN_HANDOFF.
- normal email/send/Git/dev operations can be allowed.
- uncertain side effects are verified before retry.
- operation idempotency preserved.

### 7. Long-running work
- checkpoints.
- resumable tasks.
- process/session persistence where appropriate.
- progress/status reporting.
- bounded retries.
- failure recovery.
- stop conditions.
- owner takeover and hand-back.

### 8. Human remote control
Personal remote desktop remains useful even before commercialization:
- view Mac remotely;
- pointer/keyboard control;
- immediate human takeover;
- Private Human mode;
- hand control back to AI;
- encrypted transport;
- no default screen recording/storage.

### 9. Self-diagnostics
The agent should detect and explain:
- missing Accessibility.
- missing Screen Recording.
- stale native helper.
- tunnel failure.
- Keychain/auth problems.
- browser automation failure.
- full/dev mode mismatch.
- disconnected helper.
- blocked policy decision.
- failed updater/install.

Where safe, it should repair its own non-security-critical runtime problems.

### 10. Personal workflow integrations
Prioritize integrations that increase Komlan's daily output:
- Gmail/email.
- Calendar.
- browser accounts.
- GitHub.
- SaaS project administration.
- job/business research where requested.
- development tools.
- files/documents.

Do not build broad commercial integrations merely for feature-count.

## Personal Assistant 1.0 evaluation

Do not call the personal assistant "fully capable" based only on unit tests.

Build a real-world benchmark of at least 100 tasks across:
- files
- coding
- Git
- browser
- authentication
- communication
- system settings
- app management
- downloads
- remote recovery
- multi-app workflows
- long-running workflows
- failure recovery

Track:
- task success rate
- human interventions
- wrong-action rate
- retries
- policy false positives
- policy false negatives
- latency
- recovery success
- sensitive-data leaks
- connection failures

Target:
- >=95% success on normal supported personal tasks;
- near-zero wrong-target actions;
- zero credential/secret disclosure;
- low human-intervention rate outside legitimate human-auth boundaries;
- restart/reboot recovery proven.

## Current work order

Follow G0–G7 in ROADMAP-REALIGNMENT-2026-10-15.md. First repair privacy and personal-owner prerequisites; then complete original FS-0 through FS-9 before consumer automation. Minimum task safety precedes simultaneous live agents; durable workflows and the full remote/PWA experience remain open. All old P0–P5 items are retained in ROADMAP-TRACEABILITY.json and the complete archive. No mandatory timer or enterprise approval matrix is introduced for Komlan.

## Commercial work explicitly deferred

Defer unless required by personal reliability:
- billing;
- pricing;
- marketing site;
- enterprise organization admin;
- multi-tenant RBAC;
- dual approval;
- compliance exports;
- commercial policy simulator UI;
- fleet administration;
- sales packaging.

Architecture may remain commercial-ready, but implementation priority is personal capability.

## Exit criterion before commercial focus

Move primary focus to commercialization only when Personal Commands is routinely capable of operating Komlan's Mac as the preferred assistant for substantial real work, including building and operating other projects, with reliable recovery and acceptably low human intervention.

The personal agent should become the tool used to help build the commercial product.
