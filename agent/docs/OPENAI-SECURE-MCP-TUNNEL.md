# OpenAI Secure MCP Tunnel — ChatGPT/Codex to Personal Commands

## Goal

Give supported OpenAI products a private outbound route to the Personal Commands MCP server on this Mac without exposing an inbound port.

The connection path is:

```
ChatGPT / Codex
      |
OpenAI Secure MCP Tunnel
      |
outbound HTTPS only
      |
tunnel-client on Mac
      |
stdio child process
      |
Personal Commands MCP
      |
Mac
```

The tunnel uses the agent's stdio MCP entry point rather than the authenticated localhost HTTP listener. This avoids forwarding the local MCP bearer token through the tunnel and keeps the existing loopback service independent.

## Critical secret rule

Never use an API key that has appeared in:
- chat;
- source control;
- screenshots;
- terminal logs;
- shell history.

Revoke an exposed key and create a new tunnel runtime key.

The runtime key is stored in macOS Keychain under service:

`personal-commands-openai-tunnel`

It is loaded only by the tunnel runner. The MCP stdio wrapper explicitly removes OpenAI control-plane credentials from the child process environment.

## One-time OpenAI Platform step

In OpenAI Platform tunnel settings:

1. Create a Secure MCP Tunnel.
2. Associate it with the Platform organization and the ChatGPT workspace/product context that will use it.
3. Copy the non-secret `tunnel_id`.
4. Ensure your account has Tunnels Read + Use; tunnel creation/editing requires Read + Manage.

## Mac setup

From the installed/checkout `agent/` directory:

```bash
zsh scripts/install-tunnel-client.sh
zsh scripts/store-tunnel-key.sh
zsh scripts/set-tunnel-id.sh tunnel_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
zsh scripts/run-openai-tunnel.sh
```

The first command uses OpenAI's supported Homebrew path on macOS.

After interactive validation, install persistent startup:

```bash
zsh scripts/install-tunnel-launchagent.sh
```

## Health / diagnostics

The tunnel binds its local health/admin surface to loopback on an ephemeral port and writes the resolved URL to:

`~/.komlan-agent/openai-tunnel-health.url`

Use the official client diagnostics before connecting ChatGPT:

```bash
tunnel-client help doctor
```

Then follow the installed client's supported doctor syntax for the active environment/profile.

Do not enable raw HTTP logging. It can expose sensitive headers and payloads.

## ChatGPT connection

In ChatGPT custom MCP/app setup, choose **Tunnel** as the connection type and select/paste the tunnel ID.

The ChatGPT workspace must be authorized to see/use the same tunnel.

After adding the app, reload/open a conversation in which the custom tools are available and run harmless smoke tests first:

1. `system.health`
2. `policy.status`
3. list a disposable directory
4. create/read/Trash a disposable file
5. harmless process command
6. screenshot after Screen Recording permission

## Current product-access caveat

ChatGPT custom MCP capabilities are plan/workspace dependent. If the current ChatGPT workspace permits only read/fetch custom MCP tools, the tunnel can still prove connectivity but computer-changing actions will not be available in that ChatGPT surface. Full tool execution can still be exercised from a supported Codex/API flow using the same tunnel.

## Why stdio

- no public inbound port;
- no local HTTP auth token forwarded through OpenAI;
- no need to weaken the existing loopback HTTP service;
- one tunnel process owns one stdio MCP child;
- existing cross-process idempotency protection covers simultaneous local HTTP + tunnel stdio agent processes.

Do not run two tunnel-client instances using the same tunnel ID with stdio bindings.
