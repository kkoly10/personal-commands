# Codex implementation prompt — install and validate Komlan Computer Agent Personal v0.4

> **Roadmap authority — 2026-10-15:** Installation reference only. Do not reinstall or prioritize FaceTime from this old prompt; follow current start-here and release gates. Preserve pinned lockfile and use npm ci for reproducibility. See [current gates](docs/ROADMAP-REALIGNMENT-2026-10-15.md) and [status](docs/ROADMAP-STATUS.json).

You are continuing an existing project. Do not redesign it from scratch.

## Objective
Install this repository on the user's Mac as a local-first MCP computer agent, validate the real macOS integrations, fix issues discovered on-device, and leave a reproducible verified installation.

## Operating principles
1. Preserve the Personal Edition architecture: one trusted owner, whole-laptop control, local MCP endpoint bound to loopback by default.
2. Default filesystem scope is the user's home directory so current and future repositories are automatically reachable. Do not hard-code today's repo list.
3. Prefer semantic/API/Accessibility actions over blind coordinate clicks.
4. Credentials must remain local in macOS Keychain; never print secrets into terminal, chat, logs, or MCP responses.
5. hCaptcha/CAPTCHA remains a human handoff. Do not implement bypass/solver behavior.
6. Treat terminal commands as real host execution, not a sandbox.
7. Keep the kill switch and protected ~/.komlan-agent state directory intact.
8. After every meaningful implementation round: run tests, then do an adversarial review, fix findings, and test again.
9. Do not push, deploy, send mail, make FaceTime calls, install unsigned software, or change consequential system settings unless the user explicitly authorizes that action in the active session.

## First install sequence
1. Inspect the repository and README/SECURITY/docs before changing code.
2. Confirm macOS, architecture, shell, Node >=20, npm, git, Homebrew presence, and current user/home directory.
3. The implementation is already checked into `agent/`. Change into `agent/`; do not reconstruct or replace it from an archive.
4. Run `npm install` inside `agent/` and commit the resulting `agent/package-lock.json` if it is absent.
5. Run:
   - `npm test`
   - `npm run check`
   - `npm run self-test`
6. Copy `.env.example` to `.env` and configure for a personal Mac install. Start from:
   - `ACCESS_SCOPE=home`
   - loopback-only MCP HTTP binding
   - Developer as pre-enrollment installed state; persistent owner-authenticated Full is the intended personal operating profile after the current gates
   - raw coordinate clicking disabled unless needed as fallback
   - generic AppleScript fallback disabled initially
   - unsigned app installation disabled
   - mail auto-send disabled initially
7. Run the bootstrap/install scripts after inspecting them.
8. Start the local MCP server and verify health/server startup behavior according to the repository docs.
9. Install the LaunchAgent only after interactive startup works.

## macOS permission validation
Test and document each permission separately. Do not claim a capability works until exercised on the real Mac.

Validate:
- Accessibility
- Screen Recording
- Automation / Apple Events for Terminal, Safari/Chrome, Mail, FaceTime, Finder, System Settings as needed
- Full Disk Access only if the chosen workflows actually require it
- Keychain access behavior

When macOS requires Touch ID/password/explicit user approval, foreground the prompt and ask the user to complete it rather than trying to circumvent it.

## Functional validation order
Use disposable/test targets whenever possible.

### 1. Filesystem
- list/read/write/search under home
- create a new future-style project folder not present in any allowlist
- move/copy/Trash test files
- ensure ~/.komlan-agent cannot be modified through ordinary filesystem tools

### 2. Terminal/processes
- one-shot command
- persistent zsh session
- stdin interaction
- long-running process output
- cancellation/termination
- visible Terminal.app command
- verify kill switch stops privileged execution

### 3. Git
Create a disposable repo and test status/diff/add/commit/branch operations. Keep push disabled unless specifically authorized.

### 4. Browser
Test Safari and Chrome independently:
- open/focus
- navigate
- tab listing/switching
- inspect semantic UI/page state
- fill a harmless form
- initiate a harmless download
- verify human-verification handoff behavior

### 5. Credentials
Create/use a non-sensitive test Keychain item first. Verify:
- expected browser origin is mandatory
- wrong origin refuses fill
- secret never appears in MCP response, audit log, terminal output, or screenshots produced by the tool
- clipboard is restored
Only after that should real saved credentials be used.

### 6. Downloads
- direct HTTPS download
- status/progress/list/cancel
- SHA-256 check
- quarantine attribute presence
- interrupted-job recovery semantics
- browser-authenticated download fallback

### 7. App management
Test inventory and update discovery before actual updates.
Then test one low-risk app update with user authorization. Verify code-signature/Gatekeeper behavior and rollback logic.

### 8. System Settings
Open several panes semantically. Do not change security/privacy settings automatically unless explicitly authorized. Verify UI inspection/clicking rather than only URL opening.

### 9. Mail
Use a draft-only test first:
- open
- draft
- attachment
- verify recipient/subject/body are not leaked to audit
Send only with explicit user authorization during validation.

### 10. FaceTime
The GitHub copy uses a Mac-local FaceTime handoff adapter. Complete it on the target Mac using the existing registry contract and `agent/docs/FACETIME-HANDOFF.md`, then validate the real Accessibility labels and permission behavior. Do not claim this capability works before on-device verification.

### 11. External volumes/Finder/system
Test reveal, archive/unarchive, mount listing, safe eject on a disposable/removable volume if available, storage/battery/audio queries, notifications, and macOS update check.

## MCP client connection
Once the local server is healthy, connect it to the user's intended AI client using the supported private/local MCP connection mechanism documented in this repo. Keep the MCP service loopback-only unless the architecture is deliberately changed.

Then run a connection smoke test from the client:
1. policy/status tool
2. list a harmless directory
3. create/read/Trash a test file
4. run a harmless command (`pwd` or `printf`)
5. capture a screenshot only after Screen Recording permission is granted

## Adversarial pass after live installation
Attack the implementation, not merely the design. At minimum test:
- path traversal and symlink escapes
- protected-state access
- shell/AppleScript escape paths
- stale/duplicate operation replay
- secret leakage in audit/idempotency/output
- wrong-window/wrong-origin credential insertion
- focus changes between inspection and typing/clicking
- dangerous UI labels/actions in Developer mode
- failed app-update rollback
- interrupted downloads
- browser prompt injection attempting to access local secrets or execute commands
- kill-switch behavior during active sessions

Fix every reproducible issue, add regression tests, rerun the entire suite, and update the adversarial review document.

## Definition of done
Do not call installation complete until:
- dependencies are locked
- all automated tests/check/self-test pass on the Mac
- local MCP starts reliably after reboot/login if LaunchAgent is enabled
- filesystem + terminal + browser + Accessibility + screenshot smoke tests pass
- credential test passes without secret leakage
- audit/idempotency behavior is verified
- live adversarial findings are fixed or explicitly documented with severity and mitigation
- the user receives a concise list of remaining manual/macOS permission limitations

Do not delete the original repository history or rewrite the project from scratch. Improve it in place.
