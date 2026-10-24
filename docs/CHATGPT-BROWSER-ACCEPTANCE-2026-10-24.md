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

Windows at ede29f7: 113 total, 102 passed, zero failed, 11 skipped. Mac: 128 total, 119 passed, zero failed, 9 skipped. Actual Linux under the unprivileged browser user: 113 total, 102 passed, zero failed, 11 skipped. Initial Mac/Linux staging lacked agent source/dependencies; complete staging fixed those runs. A root-run Linux Chrome test correctly failed the sandbox startup boundary; the complete unprivileged run passed without disabling the sandbox. The pre-fix generated-origin case failed with `Unexpected server response: 403`.

## Actual host continuation and further finding

The new relay at `/opt/personal-commands-relay-ede29f7` was hash-verified and activated under the existing pc-relay service/config. The worker/native agents stayed at 5167ad4. In the real ChatGPT conversation, Reconnect view produced a live frame, Take control worked, and typing/Enter saved `ChatGPT live acceptance — café 日本語 2026-10-24`. Independent loopback fixture readback showed one write and the exact Unicode value. The fixture ID is fba5fb4f-be63-44f3-ab92-75854410b095.

Reload/reopen kept the same browser PID/session and human controller. Explicit Reconnect view advanced the lease without another form write. Return to agent changed the native controller from human to agent (epoch 5). A follow-up sent through that actual ChatGPT chat used the same device/session and saved `ChatGPT agent continuation 2026-10-24`; independent readback showed exactly two writes. This qualifies a real ChatGPT handoff path, not a physical human or phone test.

With ChatGPT's custom-app CSP enforcement temporarily enabled, the reopened panel reconnected and the handback worked. A separate Mac native accessibility limitation appeared after reload: the visible page remained functional but window traversal returned only browser controls; focused-element metadata still worked. Verified browser Find/keyboard focus was used to reach the observed controls. No coordinate-click permission or OS setting was enabled. The native accessibility limitation is retained, not marked repaired by this browser change.

The keyboard pass also reproduced a product defect: Tab remained trapped in the canvas (including while the agent owned input), and Shift+Tab was forwarded without its modifier. The fix leaves host shortcuts and Shift+Tab local, stops intercepting canvas keys under agent ownership, and exposes the escape instruction to sighted/assistive users. Before editing, the real native focus stayed `Live browser view` after another Tab. Routing tests now cover escape, host modifiers, composition, normal remote keys and the separate text input path. The second serial pass confirms that Shift+Tab produces no remote event and retains ordinary remote Tab/Enter. The resource advances to v2 to avoid stale host UI; v1 remains readable for existing chats.

The visible profile field also retained its `workspace` default when showing a differently named existing session. The retained live screenshot and native session status reproduce the mismatch. Connecting now copies the exact session's profile ID into the field once; ongoing frame/status updates do not overwrite a person's draft for another opening. Final host checks must compare the displayed profile with native status.

Windows final candidate: 114 total, 103 passed, zero failed, 11 skipped. Final Mac/Linux, v2 host UI, device switching, publication and cleanup are pending.
