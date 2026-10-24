# Actual ChatGPT browser acceptance

SCOPE-041 continuation, base source 4eee294e7edb571fba5028907d3ed67438aacfd1. The owner explicitly authorized testing through the signed-in ChatGPT chat. Preserve the approved $18/month development VM, native releases, Full/privacy/Stop settings and unrelated browser tabs. Local verification only; no GitHub CI dependency.

## Before implementation

Official [connection instructions](https://developers.openai.com/plugins/deploy/connect-chatgpt) require Refresh and a fresh conversation. On the Mac, the existing private Personal Commands plugin's **Refresh tools** completed and its description updated. A new chat at https://chatgpt.com/c/6adc09d8-98b8-83ea-ac52-11b620d2b86b discovered `browser.workspace`, opened cloud session 24ec770f-9ba3-40be-b36c-19258d55a3bd and rendered the actual MCP Apps panel. This was not an SDK test host. The panel remained disconnected with all live input controls disabled.

The real upgrade request had origin `https://mcp-app-49606f8bc84bff1aa46e6735106a1289e044c79645e71fd6.web-sandbox.oaiusercontent.com`. A bounded in-memory relay inspection emitted only the public Origin header; no packet file, tickets or credentials were retained. Exact matching against the base `https://web-sandbox.oaiusercontent.com` rejected the actual generated host. OpenAI's [Apps lessons](https://developers.openai.com/blog/15-lessons-building-chatgpt-apps) also describes generated widget subdomains. The earlier base-origin WSS check did not qualify real ChatGPT.

## Serial adversarial plan

- Reproduce the generated-origin rejection with actual WebSockets before fixing it.
- Allow generated single-label HTTPS subdomains only when the operator explicitly configures the documented ChatGPT sandbox rule. Keep exact origin behavior and session-bound signed tickets.
- Reject look-alike suffixes, nested hosts, wrong schemes/ports, credentials, paths and opaque `null` origins. An allowed origin without a valid ticket must still fail authentication.
- Do not claim that issued viewer metadata proves a rendered client or live frame. A fresh real ChatGPT trial must independently show live content, Take control, one disposable form save/readback and explicit handback. Test reconnect without replay and the local Mac/Windows selections separately.
- Run applicable suites locally on Windows, Mac and the actual Linux relay. Record source hashes, skips, actual chat evidence and cleanup. Preserve separate phone, Claude, recovery/soak and commercial gates.

## Implementation and second adversarial pass

The relay now supports the explicitly configured `https://*.web-sandbox.oaiusercontent.com` rule. Its matcher accepts exactly one valid DNS label over HTTPS. It is not a general glob matcher; other configured origins retain exact matching. Empty/absent Origin handling for native agents and all role/channel/session/principal/expiry ticket checks retain their existing behavior. No native device, credential, permission or browser profile code changed.

The broker also reports `clientConnection: not_observed` and `clientRendering: not_observed` in model-visible results. The tool description states that issued viewer metadata is not proof of a live client. This addresses the real chat's overclaim that service-side `viewer_ready` alone meant successful display/control.

The serial second pass checked the single-label and 63-character boundaries, regex anchors, look-alike suffixes, nested hosts, wrong protocols/ports, userinfo, paths, query/fragment, literal wildcard and opaque/missing origin inputs. The configured family requires explicit opt-in. Actual WebSocket tests retain exact session-ticket validation and reject an invalid ticket even from an allowed generated origin. Existing replay/cross-session/capacity and explicit routing tests remain green.

Windows: connection suite 113 total, 102 passed, zero failed, 11 skipped. The pre-fix generated-origin case failed with `Unexpected server response: 403`. Mac/Linux, deployed relay and actual post-fix ChatGPT acceptance are pending.
