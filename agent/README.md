# Komlan Computer Agent — Personal v0.4

A local-first MCP computer-control agent for one trusted owner. v0.4 keeps the whole-laptop model from v0.3 and adds the operational capabilities needed for day-to-day ownership of a Mac: direct downloads, application inventory/install/update flows, Keychain-backed credential filling, Apple Mail compose/send, System Settings navigation, external-volume controls, archives, storage/battery/audio status, notifications, and OS-update checks.

The goal is not “control my current repositories.” The goal is a durable personal operating layer over the entire laptop, including future projects and applications.

## Access model

Choose one filesystem scope:

- `ACCESS_SCOPE=home` — entire macOS home directory; recommended personal default.
- `ACCESS_SCOPE=custom` — explicit `ALLOWED_ROOTS` only.
- `ACCESS_SCOPE=full_disk` — filesystem tools may address `/`; macOS TCC permissions still decide what is actually accessible.

Additional roots can be added for external drives such as `/Volumes/MySSD`.

The local agent state directory (`~/.komlan-agent`) remains protected from normal filesystem tools even when the home directory or disk is in scope.

## Capability map

v0.4 registers **101 computer tools** (plus `agent.capabilities`). Major families include:

- Filesystem: list, info, read, multi-read, search, write, append, mkdir, move, copy, Trash, exact replacement.
- Git: status, diff, log, branch, add, commit, branch switch, optional push.
- Processes: one-shot execution, long-running sessions, input/output, termination.
- Terminal: raw zsh, persistent interactive sessions, visible Terminal.app command execution.
- macOS apps: list/open/focus/quit apps, open paths, semantic menus and Accessibility control.
- Screen/UI: screenshots, Accessibility snapshots, semantic clicks, text entry, keyboard shortcuts, coordinate fallback, scrolling.
- Browser: Safari/Chrome family URLs, titles, tabs, page handoff for human verification.
- Downloads: background HTTPS downloads, progress, cancellation, SHA-256 verification, persistent job state, macOS quarantine tagging.
- App management: installed-app inventory, Homebrew/App Store update checks, one-app updates, update-all, built-in updater UI, signed DMG/ZIP/.app installation, visible PKG installation, code-signature/Gatekeeper checks.
- Credentials: local macOS Keychain broker that fills the focused field without returning the secret to the model; browser fills require origin verification.
- Mail: open Apple Mail, create visible drafts, send mail when explicitly enabled, include attachments.
- System/Finder: open Settings panes, disk/battery/audio status, set volume, notifications, mounted volumes/eject, Finder reveal, Downloads folder, ZIP create/extract, macOS update checks.
- FaceTime: status, prepare/confirm calls, answer, decline, end.
- Clipboard: optional read/write.
- Generic AppleScript: optional last-resort full-mode escape hatch.
- Policy/audit: kill switch, local capability flags, redacted audit trail, persistent idempotency protection.

## Downloads

`download.start` initiates an HTTPS download without requiring a browser. It returns immediately with an ID. Use `download.status`, `download.list`, and `download.cancel` to manage it.

Key behavior:

- HTTPS-only by default.
- Optional expected SHA-256.
- Per-download and global size bounds.
- Writes to a temporary partial file and publishes the destination only after completion and quarantine tagging. Without `overwrite`, atomic exclusive publication preserves any file created concurrently.
- Persistent download state under the protected agent state directory.
- Interrupted downloads are reported as interrupted after an agent restart rather than falsely reported as active.
- macOS quarantine metadata is applied by default so Gatekeeper still participates in downloaded software checks.
- Signed URLs are stripped of query/fragment data in replies, persisted job state, and audit logging. Interrupted partial files can be cancelled after a restart.

Browser-authenticated downloads remain possible through Safari/Chrome UI control when a direct URL cannot be used.

## Application install and updates

The agent can inventory applications and support several update paths:

- Homebrew casks/formulae: check, update one, or update all.
- Mac App Store: `mas` CLI when installed; otherwise use App Store/UI automation.
- Direct-distribution apps: open their common **Check for Updates** menu when available, then inspect/control the updater using semantic UI tools.
- Local `.app`, `.zip`, and `.dmg` installers: code-signature + Gatekeeper assessment before installation; existing app is backed up and restored if replacement fails.
- `.pkg`: opened visibly in Installer so macOS can request authentication/consent instead of silently bypassing it.

Unsigned or Gatekeeper-rejected apps are denied unless `ALLOW_UNSIGNED_APPS=true` is deliberately enabled.

## Credentials

`credential.fill_keychain` uses the compiled Mac-local Swift broker to obtain a secret through the local Keychain CLI and set the focused **secure password field** through Accessibility. It returns no password and never touches the clipboard.

For browsers, `expectedOrigin` is mandatory. The native helper derives the origin from Accessibility, checks it before obtaining the secret and again before insertion, and rechecks app, window, and focused-field identity. Use `ui.focus_element` first when browser focus is ambiguous. Secure values are always redacted in snapshots, including when `includeValues=true`.

Some browser password fields hide their AX value, so `valueVerified=false` does not mean insertion failed. The Mac validation used a private local form to independently compare the inserted test password's SHA-256. Real login completion must still be observed separately. Keychain may require human approval; no permission prompt is circumvented.

## Apple Mail

- `mail.open`
- `mail.compose_draft`
- `mail.send`

Sending is separate from drafting and requires `AGENT_MODE=full` plus `ALLOW_MAIL_SEND=true`. Message bodies, subjects, and recipients are redacted/hashed in the local audit trail.

## Settings and machine operations

The agent can open common System Settings areas directly, including privacy/security, accessibility, Wi‑Fi, Bluetooth, display, sound, battery, keyboard, trackpad, users, and software update. Generic UI tools can then operate the visible pane where macOS allows automation.

Additional system helpers include storage, battery, audio volume, notifications, mounted volumes/eject, Finder reveal, ZIP archive operations, and macOS update checks. OS updates are intentionally not silently installed in v0.4 because macOS may require authentication/restart and disconnect the agent; the agent can open the update UI and control it visibly during live testing.

## Terminal control

### Headless

- `terminal.exec`
- `terminal.start`
- `terminal.input`
- `terminal.read`
- `terminal.terminate`

`terminal.start` defaults to owned pipes. On macOS, pass
`inputTransport:"pty"` when a CLI requires a real TTY. The verified native
relay keeps the shell and its foreground commands in the managed process
group so Stop, Private Human and owned-session termination still reach them.
Use `terminal.read` to see a prompt, `terminal.input` to supply an authorized
answer, and read the same session for the command's observed result and exit.
The agent does not answer prompts automatically. Windows still offers
pipe-backed PowerShell with mirrored `Read-Host` prompts; a PTY request returns
`TERMINAL_PTY_UNAVAILABLE` until a native ConPTY relay is qualified.
PTY programs can echo submitted input into captured output, so use the
credential tools for secrets instead of `terminal.input`.

### Visible Terminal.app

- `terminal.app_run`

Raw terminal paths require `AGENT_MODE=full` and `ENABLE_HOST_SHELL=true`.

## FaceTime

FaceTime remains available through explicit semantic controls. Call side effects require Full mode plus `ALLOW_FACETIME_CALLS=true`.

## CAPTCHA / hCaptcha / reCAPTCHA

The agent does not solve or bypass human-verification challenges. It detects common CAPTCHA/hCaptcha/reCAPTCHA/Turnstile states, pauses browser automation, requires the user to foreground and complete the workflow, and resumes after the challenge is completed manually.

## Recommended personal configuration

The provided `.env.example` starts in Developer mode. Full mode and the relevant local flag are both required for raw terminal commands, credentials, calls, email sending, app updates, and app installation. These flags do not substitute for the owner's authorization.

```env
ACCESS_SCOPE=home
AGENT_MODE=developer
ALLOW_COORDINATE_CLICKS=false
ENABLE_APPLESCRIPT=false
ALLOW_GIT_PUSH=false
ALLOW_FACETIME_CALLS=false
ALLOW_APP_UPDATES=false
ALLOW_APP_INSTALLS=false
ALLOW_MAIL_SEND=false
ALLOW_UNSIGNED_APPS=false
QUARANTINE_DOWNLOADS=true
ALLOW_CATASTROPHIC=false
LOCAL_MCP_TOKEN_KEYCHAIN_SERVICE=komlan-computer-agent-mcp
```

## Install on the Mac

Continue this checkout in `agent/`:

```bash
zsh scripts/bootstrap-macos.sh
# Review the local .env, then validate interactive startup:
npm run mcp:http
# Stop interactive startup before installing the persistent service:
zsh scripts/install-launchagent.sh
```

Bootstrap uses the lockfile, provisions a local Keychain token, compiles the native Accessibility helper with Xcode command-line tools, and runs tests/check/self-test. It does not grant macOS permissions. Install copies the agent into `~/Library/Application Support/KomlanComputerAgent` and installs `com.komlan.computer-agent` in the user's LaunchAgents. The installed `.env` is preserved on subsequent installs.

HTTP is loopback-only (`127.0.0.1:8790`) and requires the Keychain-backed Bearer token for health and MCP requests. Host and Origin validation are also enforced. Never print the token or run `scripts/mcp-auth-header.mjs` into chat/terminal output: that helper is solely for the authenticated MCP client's private pipe.

## Current verification

On macOS 26.3.1 / Apple Silicon, October 14, 2026:

- **69/69 automated tests pass**, including native wrong-app refusal on this Mac.
- Syntax/dependency check passes across **65 JavaScript modules**; npm audit reports zero findings.
- Self-test passes; **101 computer tools plus capabilities** are registered.
- Installed authenticated MCP integration: core live checklist **13/13** passes.
- Safari and Chrome secure Keychain fill, origin refusal, clipboard preservation, and response/audit redaction passed. Independent DOM hashes confirmed exact insertion.
- Chrome tab switching, navigation, native keyboard input, and browser-cookie download passed.
- Real direct-download cancellation and restart recovery, disposable DMG eject, Gatekeeper inspection, Mail draft/attachment, authorized self-email delivery, and authorized Homebrew GitHub CLI update passed.
- Synthetic verification pause/resume passed. No real CAPTCHA was solved or exercised.

The authorized outgoing FaceTime test passed: exact recipient verified, live End control used, then status returned to New with no active call. Launch Services opening fixed foreground activation, and native phone-chip parsing handles identical formatted/raw addresses while rejecting mixed addresses. Native builds now carry source/binary hashes; checks, installation, and runtime refuse stale helpers.

Installation validation is **not complete**. Terminal permission is now on and a visible Terminal command was verified by its output file. Safari and Chrome final input/download checks and actual Settings sidebar navigation pass; the owner confirmed notification visibility. Codex's MCP configuration is enabled, but this conversation has not loaded the custom tools. Actual reboot/login persistence and incoming FaceTime answer/decline need a human-assisted session.

See `docs/ADVERSARIAL-REVIEW-v0.4.md` and `docs/OPERATIONS-v0.4.md`.
