# ChatGPT cannot discover the enrolled Windows device

Scope SCOPE-020. The owner's phone screenshot shows a conversation using Personal Commands Mac and claiming that Windows is not separately accessible. This concerns ChatGPT's loaded plugin bindings, not publisher signing for native Windows additions.

## Ground truth and cause

The cloud lists both computers online. A real owner-authenticated call to Windows `system.info` returns `win32`; the installed worker's device ID matches that cloud device. Local hardware metadata identifies ASUSTeK GL752VW. The live hub's `tools/list` returns 128 tools, including `devices.list`, `devices.select`, `devices.capabilities`, `devices.call`, `devices.receipt` and `devices.add`.

This chat exposes the old Mac tools and none of those six device tools. A real call through the connected ChatGPT `system.health` tool returns a cloud request receipt, proving the plugin already reaches the cloud hub, but original tools intentionally retain the Mac target. The pre-change `agent.capabilities` result contains only the Mac's native registry (109 tools), with no hub/device discovery. The Mac now reports source 4f50003; do not overwrite that independently updated installation.

OpenAI documents that [plugin details can refresh tools, descriptions and server instructions](https://developers.openai.com/api/docs/guides/custom-mcp-server), and [the plugin connection must be refreshed after MCP changes](https://developers.openai.com/plugins/build/app-quickstart). A working hub connection did not establish that an existing conversation received the new tool catalog. Previous delivery was incomplete at that integration boundary.

## Design adversarial pass

- Do not change a shared global default or redirect Mac writes to Windows. Every original tool retains its original Mac device ID.
- Discovery must remain visible when the Mac is offline; preserve the Mac error and attach independently obtained, read-only owner hub metadata.
- Preserve Private Human refusals and never substitute another computer's screen, native tool data or execution.
- Return only explicit device metadata fields; exclude credentials, arbitrary backend fields and revoked devices.
- A discovery failure must be reported as unavailable, without inventing a missing/offline Windows device or masking a successful Mac health result.
- Do not run writes through a read-only compatibility tool. Full Windows execution in ChatGPT still requires the explicit `devices.call` binding after account-side refresh.

## Implementation and second pass

The cloud MCP initialization now explains explicit multi-computer routing. Existing `agent.capabilities` and `system.health` responses include a `connection` block listing the owner's current devices and explaining which original target the old tools retain. Their schemas and original results are preserved; no new tool or approval flow is added.

Six real HTTP MCP regression tests cover fresh initialization/catalog, old capabilities, offline Mac, Private Human refusal, discovery outage, field filtering and unchanged Mac write targeting. Together with the existing three transport/store tests, nine tests pass without skips or failures. No live database write, synthetic device enrollment or real external message is required for these tests.

Deployment and actual connected-ChatGPT response verification remain separate acceptance steps. The available in-app browser was signed out during the earlier refresh attempt. The compatibility response can improve discovery for older chats, but does not claim to refresh ChatGPT's registered tool schemas automatically.
