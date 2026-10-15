# CONNECT NOW — Codex handoff for Secure MCP Tunnel

Priority: establish an outbound OpenAI Secure MCP Tunnel from this Mac to the installed Personal Commands MCP server so supported OpenAI clients can reach the Mac without exposing an inbound port.

## Secret handling

A project API key was accidentally pasted into chat earlier. Treat it as compromised.

- Do not read it from chat/history.
- Do not put it in source, shell history, logs, screenshots, environment files, or Git.
- Have the owner revoke that key.
- Create/use a fresh tunnel runtime key through the trusted OpenAI key setup flow.
- Store the fresh runtime key only in macOS Keychain via `agent/scripts/store-tunnel-key.sh` or an equivalent local secure-write flow.

## Connection architecture

Use the official OpenAI `tunnel-client` and the Personal Commands **native loopback HTTP MCP** binding:

```
OpenAI product
  -> OpenAI Secure MCP Tunnel
  -> outbound HTTPS tunnel-client on Mac
  -> MCP_SERVER_URL=http://127.0.0.1:8790/mcp
  -> installed com.komlan.computer-agent LaunchAgent
  -> Personal Commands tools
```

Do not expose port 8790 publicly. Keep the existing HTTP MCP loopback-only. Preserve its Keychain bearer token through MCP_EXTRA_HEADERS and MCP_DISCOVERY_EXTRA_HEADERS using an environment reference. Do not use MCP_COMMAND or the experimental stdio proxy. Read docs/CAPABILITY-QUALITY-AUDIT-2026-10-14.md for the TCC finding.

## Execute

1. Pull latest `main`.
2. Read `agent/docs/OPENAI-SECURE-MCP-TUNNEL.md`.
3. Run `zsh agent/scripts/install-tunnel-client.sh`.
4. Create/find an OpenAI Secure MCP Tunnel in Platform tunnel settings.
   - Associate the personal Platform organization and the ChatGPT/OpenAI product context that needs to use it.
   - Record only the non-secret `tunnel_id`.
   - If login, 2FA, account selection, billing, or explicit authorization is required, foreground it for the owner.
5. Run `zsh agent/scripts/set-tunnel-id.sh <tunnel_id>`.
6. Create a fresh runtime key using the trusted local/OpenAI Platform key setup flow. Never use the key that appeared in chat.
7. Store it through `zsh agent/scripts/store-tunnel-key.sh` using hidden input if a local secure-write helper is not available.
8. Start interactively with `zsh agent/scripts/run-openai-tunnel.sh`.
9. Use the official `tunnel-client` doctor/help commands from the installed version and inspect the loopback health/admin UI URL written under `~/.komlan-agent/openai-tunnel-health.url`.
10. Verify:
    - control-plane connection is healthy;
    - the tunnel can initialize and discover the installed HTTP MCP server;
    - `tools/list` succeeds;
    - no duplicate MCP child is started and no tunnel key is injected into the permissioned HTTP agent;
    - no public listening port was added.
11. After interactive validation, run `zsh agent/scripts/install-tunnel-launchagent.sh`.
12. Verify launchctl health and one active tunnel-client instance only.

## OpenAI client side

When the tunnel is healthy:

- In ChatGPT custom MCP/app setup, choose **Tunnel** as connection type and select/paste the tunnel ID.
- Reload/open a client session that exposes the new custom tools.
- Start with read-only smoke tests: `system.health`, then `policy.status`; verify `ui.snapshot`, `screen.capture`, owned-fixture semantic browser focus/type/click, and `facetime.status`.
- Then test a disposable file create/read/Trash only if that OpenAI surface permits write tools.
- Do not test consequential Mail, FaceTime, installs, updates, or credentials during initial connection validation.

## Required report

Return:
- tunnel ID (safe to report);
- tunnel-client version;
- tunnel health/readiness state;
- whether tools/list succeeded;
- whether ChatGPT/Codex actually loaded the Personal Commands tools;
- the exact blocker if ChatGPT plan/workspace permissions prevent write tools;
- confirmation that the exposed chat API key was not used;
- any code changes made;
- adversarial findings and fixes.

Run an adversarial pass after connection:
- ensure tunnel credentials are absent from the installed HTTP agent environment and no stdio/proxy child runs;
- ensure no secret lands in logs;
- ensure only one tunnel-client owns a tunnel ID;
- kill tunnel-client and verify the Mac becomes unreachable through the tunnel;
- verify the local HTTP MCP remains loopback-only;
- verify Private Human mode still blocks AI tool access over the tunnel.
