# Personal Commands — Personal-First Product Roadmap

Date: 2026-10-15
Status: product priority decision

## Decision

Personal Commands will be developed **personal-first** before commercial product expansion.

The immediate objective is not to build every enterprise policy, commercial admin surface, billing system, or organization feature. The objective is to make Komlan's own agent exceptionally capable, reliable, low-friction, and trustworthy enough to become the primary computer-operating assistant used to work on other projects.

Commercialization remains a later layer built on top of proven personal capability.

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

## Work order

### P0 — Personal trust + reliability
1. fix/verify password-manager sensitive-surface patch;
2. persistent Full / Trusted Owner profile;
3. owner personal standing policy;
4. complete iCloud -> Gmail send validation;
5. actual reboot/login tunnel + agent persistence;
6. connection self-diagnostics and recovery.

### P1 — Authentication quality
1. improve password credential brokerage;
2. detect provider-owned passkey/QR prompts cleanly;
3. explicit human-handoff state and automatic resume;
4. push-MFA resume;
5. reduce repeated/duplicate authentication attempts;
6. later remote phone approval for Personal Commands' own authorization.

### P2 — Development leader
1. repo inspection/edit/test/build loops;
2. long-running process/session management;
3. Git workflows;
4. local/dev/staging/production awareness;
5. checkpoints and rollback;
6. project/tool integrations.

### P3 — Personal remote desktop
Continue v0.5 human-remote work after the personal command/auth foundation is stable:
1. ScreenCaptureKit helper;
2. continuous frame source;
3. encrypted viewer;
4. native input;
5. takeover/handoff;
6. Private Human enforcement;
7. remote reliability.

### P4 — Personal assistant benchmark
Build and run the 100+ task benchmark. Fix failures until Personal Assistant 1.0 exit criteria are met.

### P5 — Commercialization
Only after Personal Assistant 1.0:
- Guarded Full hard boundary;
- commercial onboarding profiles;
- organization policy;
- account/billing;
- enterprise recovery/admin;
- installer/updater productization;
- external security review;
- paid pilot;
- public marketing/site.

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
