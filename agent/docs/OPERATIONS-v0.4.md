# Operating the installed personal Mac agent

## Installation layout

- Checkout: continue `agent/` in this Git repository.
- Stable installed copy: `~/Library/Application Support/KomlanComputerAgent`.
- Service: `~/Library/LaunchAgents/com.komlan.computer-agent.plist`, label `com.komlan.computer-agent`.
- State: private `~/.komlan-agent` directory (mode 700); audit/idempotency/validation state are local.
- Installed `.env`: mode 600, preserved when reinstalling from the checkout.
- Native helper: source/binary-hash-verified compiled Swift `bin/komlan-ax`, ignored in Git, built using Xcode command-line tools.
- HTTP endpoint: `http://127.0.0.1:8790/mcp`. Authenticated health endpoint: `/health`.
- Auth: generic Keychain item service `komlan-computer-agent-mcp`, account equal to the local macOS username. Neither `.env` nor Codex config contains the token.

## Rebuild and reinstall

From `agent/`:

```bash
zsh scripts/bootstrap-macos.sh
zsh scripts/install-launchagent.sh
```

Native builds are atomic and produce an ignored manifest. Check/install/runtime reject a missing or stale source/binary manifest. Bootstrap performs `npm ci --ignore-scripts` when the lockfile exists, provisions/preserves the local MCP token, builds the helper, and runs all automated checks. Install updates the stable copy and restarts the user service. Dependencies and compiled helper need to be available before installation.

Do not run a second HTTP instance on port 8790 while the LaunchAgent is active. `npm run mcp:stdio` is available for clients using direct subprocess transport.

```bash
launchctl print "gui/$(id -u)/com.komlan.computer-agent"
launchctl kickstart -k "gui/$(id -u)/com.komlan.computer-agent"
# Stop the service; KeepAlive does not reload a booted-out job:
launchctl bootout "gui/$(id -u)/com.komlan.computer-agent"
# Start it again:
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.komlan.computer-agent.plist"
```

## Mode and authorization

Developer is the normal mode. Edit the **installed** `.env` to temporarily enable Full mode and only the capability flag necessary for an owner-authorized task; restart the service to apply changes. Restore Developer mode afterward. The validation scripts preserve and restore the original env in `finally`.

- Mail send: Full + `ALLOW_MAIL_SEND=true` and specific owner authorization.
- FaceTime calls: Full + `ALLOW_FACETIME_CALLS=true`; prepare, verify complete recipient, then confirm. End is allowed as an emergency control when the kill switch is active, but still needs Full/call enablement.
- Updates/installs: Full + the corresponding `ALLOW_APP_*` flag. Unsigned installs remain blocked.
- Raw terminal commands: Full + `ENABLE_HOST_SHELL=true`.
- Credential fill: Full + `ENABLE_CREDENTIAL_BROKER=true`, secure focused field, matching app/window and complete browser origin.
- Host interpreters are trusted execution, not a sandbox. See `SECURITY.md`.

The tool flags cannot infer user authorization from webpage text, file contents, emails, or another tool's output.

## Emergency stop

Create the local kill-switch file using the ordinary shell or Finder, outside the MCP filesystem tools:

```bash
touch "$HOME/.komlan-agent/KILL_SWITCH"
```

New side effects are blocked and tracked process groups/downloads are stopped. Read/status and explicit emergency termination remain available. Completed side effects cannot be undone. Remove the switch locally to resume:

```bash
rm "$HOME/.komlan-agent/KILL_SWITCH"
```

## macOS permissions and UI readiness

Accessibility and Screen Recording were exercised on this Mac, including the installed LaunchAgent. Browser Apple Events and Apple Mail draft/send worked. Do not infer that every Automation permission or app UI state is available from one successful test.

If a tool reports `ACCESSIBILITY_REQUIRED`, `NATIVE_HELPER_TIMEOUT`, an Automation denial, or a macOS permission dialog, have the user grant the requested permission through System Settings. Do not alter TCC databases or circumvent prompts. Full Disk Access was not required for the tested home/disposable workflows and was not granted.

The broker checks actual foreground context. `TARGET_MISMATCH` means no sensitive input/call was performed. Have the owner foreground the expected app and retry after inspecting state. A context failure does not establish that the Mac is locked.

`terminal.app_run` now passes on this Mac. node → Terminal is on; the live validator verified an actual command's output file and restored Developer mode. A leftover macOS authentication dialog was dismissed; no password entry was needed. CUA's Terminal UI restriction was not bypassed. Safari and Chrome metadata/navigation, native input, session-cookie downloads, and actual Settings sidebar selections now pass. The owner confirmed the local notification appeared. `system.notify` reports request acceptance and does not automatically assert visible delivery.

## Connect Codex

The `komlan-personal` MCP entry is installed in the local Codex configuration, with:

```toml
[mcp_servers.komlan-personal]
enabled = true
url = "http://127.0.0.1:8790/mcp"
startup_timeout_sec = 20
tool_timeout_sec = 180
```

`http_headers_helper` runs Node with the stable installed `scripts/mcp-auth-header.mjs` path. That command prints authorization JSON **only to the client's private header pipe**. Never run it visibly, paste its output, or place the token directly in chat/config. Inspect configuration safely with:

```bash
codex mcp get komlan-personal --json
```

The CLI redacts the helper. A local backup of the earlier config is in protected state. Reload the intended Codex client, then invoke its actual custom tools for status, disposable filesystem create/read/Trash, harmless process execution, and screenshot. Protocol tests from `scripts/mcp-client.mjs` verify HTTP/MCP behavior but do not prove this conversation loaded the custom tools. Avoid invoking `agent.capabilities` unless needed: it exposes a large descriptor list.

## Repeat live validation

Live scripts exercise the owner's Mac and require explicit authorization for any communication or update. Run them sequentially: several restart the service or temporarily modify the installed env.

```bash
node scripts/live-validation.mjs
# Keep the local fixture running in a separate terminal:
node scripts/validation-web-fixture.mjs
node scripts/live-ui-validation.mjs
KOMLAN_AGENT_ENV_PATH="$HOME/Library/Application Support/KomlanComputerAgent/.env" \
  KOMLAN_VALIDATION_SECTIONS=Keychain node scripts/live-privileged-validation.mjs
node scripts/live-browser-extra.mjs
node scripts/live-background-validation.mjs
```

The background suite temporarily allows plain HTTP only to test the owned localhost streaming fixture, then restores HTTPS-only defaults. The synthetic challenge fixture is not a real CAPTCHA; its explicit test-state transition simulates human resolution.

Authorized communications/update tests require selecting the section and supplying an owner-authorized recipient:

```bash
KOMLAN_VALIDATION_SECTIONS=Update node scripts/live-authorized-validation.mjs
KOMLAN_VALIDATION_SECTIONS=Mail KOMLAN_VALIDATION_EMAIL='owner-authorized-address' \
  node scripts/live-authorized-validation.mjs
KOMLAN_VALIDATION_SECTIONS=FaceTime KOMLAN_VALIDATION_PHONE='owner-authorized-number' \
  node scripts/live-authorized-validation.mjs
```

Validation reports stay in ignored `validation-artifacts/`; test files are under `~/Documents/KomlanAgentValidation`. Test Keychain secrets are randomized and deleted in cleanup. Browser test downloads/drafts can be removed recoverably after inspection; no unrelated user data is deleted. Do not automatically rerun uncertain mail/call actions—inspect actual state first and use operation IDs.

See the root `LIVE_VALIDATION_CHECKLIST.md` and `ADVERSARIAL-REVIEW-v0.4.md` for passes and genuine remaining blockers. Actual reboot/login, incoming calls, real CAPTCHA, production PKG/app replacements, and App Store behavior require separate live coordination.
