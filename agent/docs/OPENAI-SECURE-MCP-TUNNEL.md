# OpenAI Secure MCP Tunnel — Personal Commands

## Production architecture

OpenAI product → outbound official tunnel-client → native Streamable HTTP at
`http://127.0.0.1:8790/mcp` → the installed `com.komlan.computer-agent` LaunchAgent.

Use `MCP_SERVER_URL`, never `MCP_COMMAND` or the experimental stdio proxy.
The installed HTTP agent owns the macOS Accessibility/Screen Recording context.
A second stdio AgentRuntime does not inherit that authorization. The old
`tunnel-mcp-stdio.sh` therefore fails closed. See the repository's
`docs/CAPABILITY-QUALITY-AUDIT-2026-10-14.md`.

## Credentials

Never use a key exposed in chat, logs, screenshots, shell history, or Git. Revoke
an exposed key. Use the trusted OpenAI/local flow for a fresh runtime key.
Persistent secrets belong only in macOS Keychain:

- OpenAI runtime key: `personal-commands-openai-tunnel`.
- Existing HTTP MCP bearer token: `komlan-computer-agent-mcp`.

The runner reads both into memory. It uses an environment reference in
`MCP_EXTRA_HEADERS` and `MCP_DISCOVERY_EXTRA_HEADERS` for the **local MCP**
Authorization header. These are not control-plane headers. No key is placed in
argv, YAML, .env, launchd's plist, or logs. The local MCP listener remains
loopback-only and authenticated.

To store a new key with hidden input, use `zsh scripts/store-tunnel-key.sh`.
For an explicitly selected download, use
`swift scripts/store-tunnel-key.swift --file /absolute/path/to/selected-key.txt`.
The helper uses Security.framework rather than secret-bearing command arguments.
Remove the plaintext download after verifying the Keychain item and live use.

## Setup and diagnostics

Create/select a Platform Secure MCP Tunnel associated with the intended Platform
organization and ChatGPT workspace. Creators need Tunnels Read + Manage; the
runtime principal/operator needs Read + Use. Keep admin keys out of the daemon.

From the checkout's `agent/` directory:

```sh
zsh scripts/install-tunnel-client.sh
zsh scripts/set-tunnel-id.sh tunnel_<actual-id>
zsh scripts/run-openai-tunnel.sh doctor
zsh scripts/run-openai-tunnel.sh
```

Sync the corrected runner and OS-lock helper to the stable Application Support
installation. After interactive validation, run the stable installation's
`zsh scripts/install-tunnel-launchagent.sh`. It invokes zsh explicitly, retries
transient launchctl bootstrap failures, and waits for readiness. Never run a
second instance with the same ID. The OS lock is held across exec; duplicate
startup does not remove the current health URL. Doctor remains usable while the
daemon owns its lock. The LaunchAgent has KeepAlive and RunAtLoad enabled.

The runner writes its ephemeral **loopback-only** health address to
`~/.komlan-agent/openai-tunnel-health.url`.

```sh
tunnel-client health --url-file ~/.komlan-agent/openai-tunnel-health.url --require-control-plane-poll --json
```

Check `/healthz`, `/readyz`, `/health?details=true`, and `/ui`. Successful polling
is separate from local readiness. The runner explicitly disables raw HTTP logs,
remote admin UI, ambient proxy/profile overrides, and the optional auxiliary
Codex assistant bridge (0.0.16 otherwise inherits runtime credentials into it).

The HTTP server does not implement OAuth. Its well-known OAuth metadata paths
return 404 after Host/Origin validation; MCP and health still require the bearer
token. A Private Human health denial returns 503 rather than crashing the agent.

## OpenAI client validation

Choose Tunnel in ChatGPT custom MCP setup, select the existing ID, and configure
no additional upstream OAuth for this local-token transport. The tunnel itself
uses OpenAI organization/workspace access control. Review/accept the client risk
warning and confirm the app is connected.

Verify actual tools, not just a green health endpoint:

1. `system.health` and `policy.status`.
2. `ui.snapshot` and `screen.capture` from ChatGPT.
3. Semantic browser focus, typing, and click **with observed effects** on an owned
   local fixture. Chrome page buttons use exactly one guarded focused-Space
   activation; generic AXPress can acknowledge without activating them.
4. `facetime.status`, without placing or answering a call.
5. One disposable file create/read/Trash if the surface permits writes.
6. Private Human blocking, restore, restart/reconnect, and process ownership.
7. No credential leakage, duplicate runtimes, public listeners, or auth bypass.

Create `~/.komlan-agent/PRIVATE_HUMAN` **locally** to deny all tool calls,
including reads and capabilities, on HTTP and standalone stdio. Remove it locally
to resume. `KILL_SWITCH` is a separate side-effect stop that still allows reads.

Developer-mode Node/Python execution is host execution, not a security sandbox.
API-credit/plan/workspace limits, detailed telemetry discrepancies, and any
unperformed reboot validation must be reported separately from live tool success.
