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

v0.4 registers **98 MCP computer tools**. Major families include:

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
- Writes to a temporary partial file and atomically replaces the destination only after completion.
- Persistent download state under the protected agent state directory.
- Interrupted downloads are reported as interrupted after an agent restart rather than falsely reported as active.
- macOS quarantine metadata is applied by default so Gatekeeper still participates in downloaded software checks.
- Signed URLs are stripped of query/fragment data before audit logging.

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

`credential.fill_keychain` retrieves a macOS Keychain secret locally and pastes it into the currently focused field without returning the secret through MCP.

For browsers, `expectedOrigin` is mandatory. The agent verifies the browser origin before retrieving the secret and verifies it again immediately before paste. It also verifies the frontmost application/window. Clipboard contents are restored after the local paste.

The model can therefore request “log in to this site using my saved account” without receiving the password itself.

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

### Visible Terminal.app

- `terminal.app_run`

Raw terminal paths require `AGENT_MODE=full` and `ENABLE_HOST_SHELL=true`.

## FaceTime

FaceTime remains available through explicit semantic controls. Call side effects require Full mode plus `ALLOW_FACETIME_CALLS=true`.

## CAPTCHA / hCaptcha / reCAPTCHA

The agent does not solve or bypass human-verification challenges. It detects common CAPTCHA/hCaptcha/reCAPTCHA/Turnstile states, pauses browser automation, foregrounds the workflow for the user, and resumes after the challenge is completed manually.

## Recommended personal configuration

The provided `.env.example` is tuned for the requested private whole-laptop use case. It enables broad functionality while keeping known catastrophic shell patterns and unsigned app installation disabled.

Important defaults:

```env
ACCESS_SCOPE=home
AGENT_MODE=full
ENABLE_HOST_SHELL=true
ENABLE_UI_AUTOMATION=true
ENABLE_BROWSER_CONTROL=true
ENABLE_DOWNLOADS=true
ENABLE_APP_MANAGEMENT=true
ENABLE_CREDENTIAL_BROKER=true
ENABLE_MAIL_AUTOMATION=true
ALLOW_APP_UPDATES=true
ALLOW_APP_INSTALLS=true
ALLOW_MAIL_SEND=true
ALLOW_UNSIGNED_APPS=false
QUARANTINE_DOWNLOADS=true
ALLOW_CATASTROPHIC=false
```

## Install on the Mac

When Remote Desktop Commander access returns:

```bash
unzip komlan-computer-agent-personal-v0.4.zip
cd komlan-computer-agent-personal-v0.4
cp .env.example .env
npm install
npm test
npm run check
npm run self-test
```

Then grant macOS permissions and run:

```bash
npm run mcp:http
```

or:

```bash
npm run mcp:stdio
```

The HTTP server remains loopback-only by default (`127.0.0.1:8790`).

## Current verification

Verified in the development container:

- **36/36 automated tests pass**
- static/syntax check passes across **42 JavaScript modules**
- self-test passes
- **98 registered computer tools**
- top-level dependencies remain exactly pinned

Still requires real-Mac validation:

- Accessibility hierarchy and UI element names
- Screen Recording permissions
- Safari/Chrome Apple Events and origin detection
- Keychain paste behavior against real login forms
- Apple Mail recipient/attachment automation
- FaceTime labels and call controls
- DMG/PKG installation against actual apps
- Homebrew/App Store update behavior on the target Mac
- System Settings pane URLs across the installed macOS version
- secure MCP connection from the chosen OpenAI client

See `docs/ADVERSARIAL-REVIEW-v0.4.md` and `docs/OPERATIONS-v0.4.md`.
