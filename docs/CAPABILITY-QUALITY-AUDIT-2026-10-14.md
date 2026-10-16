# Capability Quality Audit — 2026-10-14

Scope: live ChatGPT → Secure MCP Tunnel → Personal Commands → Mac testing against the owner's Mac.

**Historical results, not current acceptance.** The native HTTP/Full installed path was restored after this older transport problem. The [October 16 command-quality master](COMMAND-QUALITY-MASTER-ROADMAP-2026-10-16.md) and [live matrix](TOOL-QUALIFICATION-MATRIX-2026-10-16.json) now control priorities. Earlier decimal quality ratings are qualitative opinions, not statistical task-success rates. Current defects include a real Chrome crash/window state loss, three advertised but uncallable tool bindings and a concurrent development-host resource contention. New approvals/signing work is deferred.

## Overall result

Underlying installed Mac agent: **strong**.

Current end-to-end tunnel path before transport correction: **mixed** because TCC-sensitive operations were executed in a second stdio AgentRuntime rather than the already-permissioned installed LaunchAgent.

## Live passes

### System / inventory
- system.info
- system.health
- policy.status
- storage
- battery
- audio volume
- mounted volumes
- app inventory (61 apps observed)
- app update discovery
- macOS Software Update discovery
- Gatekeeper/codesign inspection

### Filesystem
- mkdir
- atomic write
- append
- read
- exact replace
- copy
- move
- content search
- multi-read
- metadata
- Trash cleanup

### Idempotency
- identical retry did not repeat append
- conflicting reuse of operationId was rejected with IDEMPOTENCY_CONFLICT

### Archives
- ZIP creation
- safe extraction
- extracted content matched source

### Processes
- one-shot Node process
- long-running interactive Node process
- stdin
- buffered stdout
- terminate

### Git
- disposable git init
- local config
- semantic status
- add
- commit
- log
- clean status
- git push correctly denied by policy

### Downloads
- HTTPS download of example.com
- completion status
- quarantine applied
- SHA-256 verification

### Browser metadata
Using an owned localhost fixture:
- Chrome open
- front title
- front URL
- tab enumeration
- semantic app focus

### Policy boundaries
- protected ~/.komlan-agent access denied
- /etc/hosts denied because ACCESS_SCOPE=home
- raw terminal denied in Developer mode
- git push denied
- generic AppleScript denied

## Important finding: Tunnel TCC context

Direct ChatGPT tunnel calls failed for:
- ui.snapshot → ACCESSIBILITY_REQUIRED
- facetime.status → ACCESSIBILITY_REQUIRED
- screen.capture → screencapture could not create image

The same underlying operations succeeded when routed to the existing loopback HTTP LaunchAgent:
- screen.capture produced a multi-megabyte PNG
- UI snapshot returned the Chrome accessibility tree
- semantic focus/type/click worked
- FaceTime status reached the permissioned agent correctly

Conclusion: the capabilities themselves are working; the stdio tunnel binding created a second process context without the installed LaunchAgent's macOS TCC authorization.

## Transport correction

Use the tunnel client's supported Streamable HTTP binding:

- MCP_SERVER_URL=http://127.0.0.1:8790/mcp
- inject the local MCP Keychain token as an MCP-only static header
- keep the HTTP MCP listener bound to loopback

This preserves one permissioned AgentRuntime and avoids a duplicate privileged stdio process.

A hand-written stdio→HTTP proxy was tested locally and correctly forwarded legacy initialize/tools/list/screen.capture, but ChatGPT's modern server/discover path received HTTP 400 through that shim. Do not use the custom proxy as the production tunnel path. Use tunnel-client's native HTTP transport.

## Quality ratings from this pass

| Capability | Live quality |
|---|---|
| Filesystem | 9.8/10 |
| Idempotency | 9.5/10 |
| Process management | 9.5/10 |
| Git local workflows | 9.4/10 |
| Downloads | 9.5/10 |
| Archives | 9.5/10 |
| System/inventory | 9.0/10 |
| Browser metadata | 9.2/10 |
| UI/Accessibility underlying local agent | 9.0/10 |
| Screen capture underlying local agent | 9.3/10 |
| Current stdio tunnel UI/screen path | 3/10 |
| Policy/safety behavior | 9.3/10 |

## Commercial/adversarial notes

1. Developer-mode allowlisted general interpreters such as Node/Python remain host execution, not a security sandbox.
2. macOS TCC permissions are process-context-sensitive; architecture must avoid creating parallel privileged runtimes.
3. system.storage exposes low-level APFS/df-style values that may be confusing in a consumer UI; present user-friendly storage semantics later.
4. app update discovery is strong for Homebrew; App Store CLI is unavailable unless mas is installed, so UI fallback depends on Accessibility.
5. clipboard, Keychain fill, external Mail send, FaceTime call placement, app update/install, and other sensitive external actions were intentionally not exercised in this ChatGPT quality pass.
6. The main disposable capability-test directory was moved to macOS Trash and the test Chrome tab was closed. A one-frame proxy screen test may remain at ~/Documents/proxy-screen-test.png until the tunnel route is restored and cleanup is confirmed.

## Next validation gate

After switching the tunnel to native HTTP binding:
1. system.health
2. ui.snapshot
3. screen.capture
4. semantic browser focus/type/click
5. FaceTime status
6. Private Human policy block
7. restart/reconnect
8. reboot persistence

## Native HTTP restoration and adversarial follow-up

The production runner was restored to native `MCP_SERVER_URL` against the
permissioned loopback HTTP LaunchAgent. The existing Keychain bearer token is
referenced only by MCP static/discovery headers. `MCP_COMMAND` is removed from the
runtime environment; the experimental stdio wrapper now fails closed.

Direct ChatGPT tool calls passed:

- `system.health`.
- `ui.snapshot`, returning the expected Chrome fixture window.
- `screen.capture`, producing valid 2880 × 1800 PNG evidence kept privately.
- Semantic app/field focus and typing, with the exact field value observed.
- Semantic page-button click, with its resulting secure-field focus observed.
- `facetime.status`, returning the available FaceTime window and New control.
- The same read/capture/status checks after tunnel crash/restart.

Additional defects found and corrected:

1. Chrome page buttons could acknowledge AXPress without activating. They now
   choose a single focused-Space activation, boundedly wait for exact button
   focus, recheck app/window and kill switch, and never retry an ambiguous press.
2. Nonexistent OAuth discovery endpoints returned authenticated-server JSON that
   doctor parsed as malformed PRMD. Those exact metadata GET/HEAD paths now
   return 404 after Host/Origin validation. MCP and health authentication remain
   mandatory. Doctor passes without pretending this bearer-token server is OAuth.
3. A Private Human denial at authenticated `/health` could reject the HTTP
   callback. It now returns a controlled 503 without crashing the agent.
4. Prior local hardening was preserved: Keychain writes without secret argv,
   single-instance OS locking, guarded privacy mode, launchd readiness/retries,
   explicit JSON logs, and disabling the optional credential-inheriting Codex
   assistant bridge.

Adversarial results:

- Missing/wrong/query-only credentials: 401; untrusted Host/Origin: 403.
- Protected state access and wrong-app typing refused through ChatGPT.
- Private Human blocked health, UI snapshot, and capture through the tunnel;
  the denied screenshot was not created. Local authenticated health returned
  503. Normal access resumed after local restoration.
- Exactly one tunnel instance, no stdio/proxy process, and no tunnel child.
- Neither tunnel key nor local bearer token was inherited by the HTTP agent.
  No control-plane header override was present; both MCP auth references stayed
  on the native MCP transport. No secret matches were found in protected logs.
- Force-stopping only the tunnel recovered automatically while preserving the
  exact HTTP agent PID/TCC process context. Subsequent ChatGPT calls passed.
- MCP and admin listeners remained loopback-only; duplicate startup was refused.
- `restart-tunnel-once.mjs` and `~/Documents/proxy-screen-test.png` were removed.
  The owned browser fixture tab/listener were cleaned up.
- 79 automated tests passed, native build/syntax/self-test passed, npm audit found
  zero vulnerabilities. CI is also configured to install zsh for Unix runner tests.

Remaining limits: an actual Mac reboot/login was not performed. The official
client reports detailed same-child MCP telemetry as unsupported for its HTTP
transport; this is separate from successful startup/polling and actual tool calls.
General interpreter execution in Developer mode remains host execution, not a
sandbox. No consequential calls, mail, installs, or credential-fill actions were
part of this transport revalidation.
