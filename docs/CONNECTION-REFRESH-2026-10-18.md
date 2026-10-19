# Personal Commands connection refresh

Scope SCOPE-021 follows the owner's request to establish a connection-refresh feature. It distinguishes two different operations: refreshing Personal Commands' device metadata and reimporting tool definitions into ChatGPT.

## Platform boundary

No ChatGPT connection-refresh action is exposed among the tools available in this conversation. [OpenAI's current documented flow](https://developers.openai.com/plugins/deploy/connect-chatgpt) is to deploy/restart the MCP server, open the connection in ChatGPT Plugins, select Refresh, confirm metadata and start a new conversation. This is not evidence of a general callable ChatGPT refresh API. The earlier statement that the assistant could refresh the connection meant operating that settings page through an authenticated browser; it should not have implied a built-in tool.

Personal Commands cannot modify ChatGPT's private tool registry from its own repository. An MCP list-change notification alone is not proof that a ChatGPT conversation reimported its tools. No undocumented ChatGPT account endpoint, credential extraction or browser-authentication shortcut is used here.

## Design adversarial pass

- Do not add a new tool that itself requires manual refresh before the owner can use the refresh feature. The existing `agent.capabilities` schema already accepts extra object fields; HTTP regression tests confirm that `refreshConnections:true` reaches the handler.
- Keep this metadata action read-only. It must never run writes, reboot computers, rotate credentials, enroll devices or silently change the Mac target of original tools.
- Work when the Mac is offline: query the independently hosted hub and its announced device catalogs, without contacting the Mac or any other computer process.
- Report a discovery failure as unavailable; report individual catalog failures as partial. Do not turn stale presence or a successful database read into proof that a computer accepts commands.
- Bound work to 16 catalogs and four concurrent reads; permit an explicit device ID for the remainder. Exclude revoked devices and reject executable fields in refresh requests.
- Every result must state `chatGptToolCatalogRefreshed:false`. Device metadata refresh must never be presented as a completed ChatGPT settings refresh.

## Implementation and second pass

Call the existing read-only tool as `agent.capabilities({refreshConnections:true})`, optionally adding `deviceId`. Normal capability calls retain their original behavior. Status/capability responses advertise this refresh action so earlier conversations can discover it without new tool bindings.

The result reloads current non-revoked device presence and announced capability metadata from the cloud. Each successfully read catalog returns its tool names and a digest of names/descriptions/schemas/annotations. The digest is a version comparison, not a publisher or readiness guarantee. Results identify completion time, partial/unavailable outcomes, bounded omissions and the unchanged ChatGPT registry boundary.

Six new HTTP tests failed before implementation. The second pass found that malformed or duplicate catalog entries could be marked successfully refreshed; a seventh failing regression drove stricter validation. All **16 cloud HTTP/store tests and 13 device-hub/startup regressions pass**, with no failures or skips. Existing schemas, tool names and risk annotations are preserved. Synthetic stores were used; no actual new computer or account was created.

The normal cloud `npm test` command also passes: 16 passes and nine explicit opt-in live-database skips. No live database credentials were supplied to that suite. A separate Node 24 cloud-connection job is now wired into GitHub Actions so these HTTP/store regressions run with the production Node version when account-side runner billing allows jobs to start. Local test success does not establish a successful hosted CI run.

## Deployed acceptance

Production deployment dpl_D728Ccj4rRutfjSyqJ9KjA8JPJHd is READY at source cb5a09bc7dd81b609b25aa0816b05377d9836ea1. The preceding dpl_3mNTmnoCeVu2aH8ohinbTCh5GfP3 is retained for rollback.

Two calls through the actual connected ChatGPT `agent.capabilities` tool succeeded without importing a new tool: one refreshed both computers, and one explicitly refreshed only Windows. The first returned completed hub metadata refresh, Windows online with 94 tool descriptions and Mac online with 122; the targeted refresh returned only Windows. Both explicitly report `chatGptToolCatalogRefreshed:false`. No computer reachability probe, process restart, credential rotation, native release update or schema migration occurred. [Installed evidence](evidence/2026-10-18/connection-refresh-installed.json) records the actual requests and results.

The owner can request a Personal Commands device-metadata refresh inside a chat that already has the old capability tool. Missing `devices.call` bindings still require ChatGPT's account-side Refresh step; this implementation does not claim to provide or replace a platform-level refresh API.
