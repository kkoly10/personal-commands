# Interactive browser research source register

October 20-21, 2026. Companion to
[the architecture and acceptance plan](INTERACTIVE-BROWSER-ARCHITECTURE-2026-10-21.md).
Primary vendor, platform, protocol and project sources only support technical
conclusions. Search results that led to unrelated consumer streaming pages,
forum claims or obsolete documentation were not used as technical evidence.
Sources describe documented capability; none is a Personal Commands live test.

The subsequent owner choice to self-host for a mostly US/Canada audience is
covered by the [hosting research and capacity supplement](SELF-HOSTED-BROWSER-CAPACITY-2026-10-21.md).
Its additional primary sources and dated public-price evidence extend this
register; the multilingual survey below remains retained.

## Multilingual and regional search record

Representative actual queries from this investigation are retained below. A
search's language, a document's translation and an executor's physical region
are three different facts. Several localized URLs returned English content in
the fetcher despite localized search excerpts; they are not independent native
engineering publications. This is a cross-region/cross-language survey, not an
exhaustive world census. Antarctica has no established offering in this survey.

| Language / regional lens | Actual query | Useful result / assessment |
| --- | --- | --- |
| English / North America | `site.browserbase.com docs live view interactive iframe browser` | Browserbase primary live-view/context docs; retrieved canonical pages directly after a narrower search returned no result. |
| French / Africa and Europe | `"Afrique" "Le Cap" "navigateur" "WorkSpaces" site:docs.aws.amazon.com/fr_fr/` | Cape Town network entry and protocol-specific exclusions; cloud-region presence is not browser availability. |
| French / Europe | `"navigateur" "distant" site:ovhcloud.com/fr/` | OVHcloud MCP infrastructure page; relevant to the distinction between a cloud MCP bridge and a streamed browser, not evidence of a browser executor. |
| German / Europe | `"Browser" "Live-Ansicht" site:docs.aws.amazon.com/de_de/bedrock-agentcore/` | Search surfaced AWS WorkSpaces Applications agent-access documentation; desktop applications/MCP/observation, a broader product than a browser. |
| Spanish / South America | `"navegador" "vista en directo" site:docs.aws.amazon.com/es_es/bedrock-agentcore/` | Browser session/automation/live-view separation; check regional support independently. |
| Portuguese / Brazil | `"navegador" "visualização ao vivo" site:docs.aws.amazon.com/pt_br/bedrock-agentcore/` | Playwright plus live viewer; also inspected Portuguese IVS realtime SDK documentation. Media SDK alone does not supply browser input. |
| Arabic / Africa and Asia | `"سطح المكتب" "المستعرض" site:learn.microsoft.com/ar-sa/windows-app/` | Microsoft Windows App target/platform matrix; web access to a managed cloud desktop is not universal web access to any local PC. |
| Chinese / Asia | `site:help.aliyun.com "浏览器" "Agent" "接管"` | Alibaba AgentBay-to-Agent-Sandbox desktop/noVNC migration guide; distinguishes automation and human interaction. |
| Japanese / Asia | `site:docs.aws.amazon.com/ja_jp/ "AgentCore" "ブラウザ" "ライブ"` | Managed browser quickstart, interactive live view and session management. |
| Korean / Asia | `site:docs.aws.amazon.com/ko_kr/ "AgentCore" "브라우저" "라이브"` | DCV Live View React integration in Korean. |
| Hindi / Asia | `ब्राउज़र रिमोट डेस्कटॉप WebRTC` | Google's Hindi Chrome Remote Desktop page explicitly describes remote computer access with WebRTC. |
| English / Oceania | `remote browser Australia site:docs.aws.amazon.com/bedrock-agentcore "Sydney"` | AgentCore per-feature table includes Sydney; qualify actual account/product limits before use. |
| English / Africa | `remote desktop browser South Africa site:aws.amazon.com dcv` | DCV web-client capabilities; no evidence that a generic cloud product is available everywhere. French regional sources supplied the Cape Town counterexample. |

Regional conclusion: North America/Europe/Asia have multiple inspected managed
browser choices; Sydney and São Paulo are listed in the inspected AWS built-in
tools table; African hosting/browser-product availability remains a specific
qualification question. Self-hosting can provide placement options but is not
a measured deployment or availability promise. No claim about a vendor's
nationality is inferred from documentation language.

## Primary references

| ID | Source | Evidence used / limitation |
| --- | --- | --- |
| S01 | [OpenAI MCP/UI quickstart](https://developers.openai.com/plugins/build/app-quickstart) | Interactive component in ChatGPT; MCP Apps standard. |
| S02 | [OpenAI UI guide](https://developers.openai.com/plugins/build/chatgpt-ui) | Standard UI resource/bridge, CSP and fullscreen; implementation still requires host tests. |
| S03 | [OpenAI reference](https://developers.openai.com/plugins/reference) | UI-only metadata, display/resource details and optional host extensions. |
| S04 | [OpenAI iframe rules](https://developers.openai.com/plugins/plugin-guidelines) | Owned domain, third-party justification, shared-host distinction and mobile testing. |
| S05 | [MCP Apps overview](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html) | Capability negotiation and progressive UI enhancement. |
| S06 | [Claude interactive connectors](https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude) | Inline/fullscreen interactive apps; not PC integration acceptance. |
| S07 | [TinyFish live preview](https://docs.tinyfish.ai/live-preview) | Stream URL/iframe; page alone does not prove human input. |
| S08 | [TinyFish profile API](https://docs.tinyfish.ai/agent-api/browser-context-profiles) | Setup/save/reuse lifecycle separate from a run. |
| S09 | [TinyFish Browser API](https://docs.tinyfish.ai/browser-api) | Isolated direct sessions, CDP endpoint, documented startup/expiry behavior. |
| S10 | [Browserbase live view](https://docs.browserbase.com/platform/browser/observability/session-live-view) | Interaction/tabs/embed; documented mobile keyboard gap and UI-level pointer restriction. |
| S11 | [Browserbase Contexts](https://docs.browserbase.com/platform/browser/core-features/contexts) | Reusable browser state; verify actual persistence/concurrency during integration. |
| S12 | [Browserbase marketplace](https://vercel.com/marketplace/browserbase/browserbase) | Native Vercel integration, not installed in this work. |
| S13 | [Kernel live view](https://www.kernel.sh/docs/browsers/live-view) | Interactive viewer and playback/connection signals; origins/ports need host qualification. |
| S14 | [Kernel profile concurrency](https://kernel.sh/docs/browsers/profiles/concurrency) | Listed in official index; page fetch failed. Detailed behavior unverified; re-read before integration. |
| S15 | [Browserless hybrid automation](https://docs.browserless.io/baas/monitor-sessions/hybrid-automation) | Human input, view-only option, browser lifetime limits. |
| S16 | [Browserless embedding](https://docs.browserless.io/baas/monitor-sessions/embedding-live-url) | Viewer WSS, sizing/focus; normal app embed is not chat-host qualification. |
| S17 | [Browserless CDP extensions](https://docs.browserless.io/api-reference/cdp-extensions) | Handoff completion reasons and user verdict versus independently verified effect. |
| S18 | [Browserless reconnect](https://docs.browserless.io/browserql/session-management/reconnect-to-browserless) | Existing session continuity bounded by absolute lifetime. |
| S19 | [Browser Use live preview](https://docs.browser-use.com/cloud/browser/live-preview) | API V4, interactive URL, read-only UI does not revoke CDP access. |
| S20 | [Browser Use interfaces](https://browser-use.com/developers) | Hosted goal agents versus controlled browser infrastructure. No pricing adopted here. |
| S21 | [AWS Live View](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/browser-dcv-integration.html) | DCV-powered interactive browser component and signed URL. |
| S22 | [AWS regions](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/agentcore-regions.html) | Per-feature availability; do not generalize one product's region table. |
| S23 | [French WorkSpaces regions](https://docs.aws.amazon.com/fr_fr/workspaces/latest/adminguide/workspaces-port-requirements.html) | Cape Town and São Paulo entries. |
| S24 | [French WorkSpaces web access](https://docs.aws.amazon.com/fr_fr/workspaces/latest/userguide/amazon-workspaces-web-access.html) | Protocol/browser/device exclusions. |
| S25 | [Spanish browser lifecycle](https://docs.aws.amazon.com/es_es/bedrock-agentcore/latest/devguide/browser-resource-session-management.html) | Browser/session/automation/viewing boundaries. |
| S26 | [German application agent access](https://docs.aws.amazon.com/de_de/appstream2/latest/developerguide/getting-started-agent-access.html) | MCP desktop application access is broader than a browser-only executor. |
| S27 | [Portuguese browser automation](https://docs.aws.amazon.com/pt_br/bedrock-agentcore/latest/devguide/browser-quickstart-playwright.html) | Localized search excerpt, fetch returned English; CDP/controller examples. |
| S28 | [Portuguese IVS SDK](https://docs.aws.amazon.com/pt_br/ivs/latest/RealTimeUserGuide/broadcast-web.html) | Realtime media infrastructure, not remote browser control by itself. |
| S29 | [Japanese quickstart](https://docs.aws.amazon.com/ja_jp/bedrock-agentcore/latest/devguide/browser-quickstart.html) | Managed browser and interactive viewing. |
| S30 | [Korean Live View](https://docs.aws.amazon.com/ko_kr/bedrock-agentcore/latest/devguide/browser-dcv-integration.html) | Embedding/video and viewport match requirements. |
| S31 | [Arabic Windows App](https://learn.microsoft.com/ar-sa/windows-app/get-started-connect-devices-desktops-apps) | Target/platform matrix; mobile/browser support must be checked per target. |
| S32 | [Chinese Alibaba desktop integration](https://help.aliyun.com/zh/agent-sandbox/agentbay-linux-desktop-migration-guide) | Desktop automation plus noVNC viewer/input, not PC's installed native helper. |
| S33 | [Hindi Chrome Remote Desktop](https://remotedesktop.google.com/?hl=hi) | Established local-computer remote access using WebRTC. |
| S34 | [Chromium Page source](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Page.pdl) | Experimental screencast, frame acknowledgements/backpressure. Pin/feature-detect versions. |
| S35 | [Chromium Input source](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Input.pdl) | Mouse/key/touch/text/IME commands; not native OS authentication access. |
| S36 | [Chrome debugger extension API](https://developer.chrome.com/docs/extensions/reference/api/debugger) | Existing-tab attachment; browser/enterprise restrictions remain. |
| S37 | [Chrome default profile change](https://developer.chrome.com/blog/remote-debugging-port) | Separate automation profile requirement. |
| S38 | [Chrome tab capture](https://developer.chrome.com/docs/extensions/reference/api/tabCapture) | User-invoked stream acquisition; does not supply input by itself. |
| S39 | [W3C Screen Capture draft](https://www.w3.org/TR/screen-capture/) | User-initiated screen sharing; draft and actual browser support distinguished. |
| S40 | [Apple SCWindow](https://developer.apple.com/documentation/screencapturekit/scwindow) | Window identity/filter capture. |
| S41 | [Windows CreateForWindow](https://learn.microsoft.com/en-us/windows/win32/api/windows.graphics.capture.interop/nf-windows-graphics-capture-interop-igraphicscaptureiteminterop-createforwindow) | Exact HWND capture primitive; separate input path needed. |
| S42 | [WebRTC TURN](https://webrtc.org/getting-started/turn-server) | Relay path for peers that cannot connect directly. |
| S43 | [noVNC](https://novnc.com/info.html) | Browser VNC client, WSS/proxy/server requirements, MPL-2.0 listing. |
| S44 | [Guacamole manual](https://guacamole.apache.org/doc/gug/introduction.html) | Browser gateway to VNC/RDP/other desktop protocols. |
| S45 | [n.eko source](https://github.com/m1k1o/neko) | Linux/WebRTC virtual browser, human interaction, Apache-2.0 listing. |
| S46 | [Selkies design](https://github.com/selkies-project/selkies/blob/main/docs/design.md) | Current WebCodecs/WSS default, optional WebRTC; Linux host scope. Check each component's license. |
| S47 | [Steel source](https://github.com/steel-dev/steel-browser) | Browser infrastructure, Apache-2.0 listing. No fleet reliability inferred. |
| S48 | [Kasm browser isolation](https://docs.kasm.com/docs/guide/browser_isolation) | Containerized browser rendered remotely; search excerpt available, fetch returned empty. |
| S49 | [BrowserBox source](https://github.com/BrowserBox/BrowserBox) | Current proprietary/licensed product; older open-source assumptions are inappropriate. |
| S50 | [Vercel WebSockets](https://vercel.com/docs/functions/websockets) | Available now, bounded function lifecycle, reconnect and external durable state. |
| S51 | [Vercel container Functions](https://vercel.com/docs/functions/runtimes/container) | OCI Functions are not an always-persistent browser process. |
| S52 | [Vercel limits](https://vercel.com/docs/functions/limitations) | Actual plan/runtime limits must be read at integration time. |
| S53 | [Vercel Daemons](https://vercel.com/docs/daemons) | Long-running worker candidate; current repo has separate tunnel daemon configuration. |
| S54 | [Supabase Broadcast](https://supabase.com/docs/guides/realtime/broadcast) | Status notifications; use authoritative durable state for recovery. |
| S55 | [Supabase changelog](https://supabase.com/changelog) | Inspected current breaking changes; no schema/runtime changes made. |
| S56 | [WebAuthn redirection in French](https://docs.aws.amazon.com/fr_fr/workspaces-web/latest/adminguide/configure-local-browser-policy.html) | Forwarding can exist without exporting a passkey. Product's new-customer closure notice prevents treating this as a current provider recommendation. |

The provider/API pages may change. Pin a selected SDK/browser version and
re-read its exact API before implementing. Regional translation pages may lag
canonical documentation. Source availability/claims are not independent tests.

## Read-only catalog discovery

Installed Vercel CLI 52.0.0 did not support the skill's newer `categories` or
`discover --category` syntax. `vercel integration discover --help` showed the
supported query form; `vercel integration discover browser --format=json`
succeeded and returned Browserbase followed by Kernel. No package/CLI upgrade,
integration provisioning, provider account, environment variable or SaaS change
was performed. Kernel's correct browser documentation redirected from
`onkernel.com` to `kernel.sh`; `docs.kernel.com` was an unrelated headset product
and was excluded.

Supabase documentation was also searched through its read-only docs connector.
The Markdown changelog endpoint failed in the web fetcher; the HTML changelog
was inspected instead. Current notes include Node 20 client support removal,
new table exposure behavior and locking changes to the internal realtime
schema. New browser tables belong in Personal Commands-owned objects; do not
modify Supabase internal schemas or assume new tables become publicly exposed.

## Review and validation record

Source frozen for this docs-only change:
`4b2156628a1d13d149a7f21b06bccbfb41204b4f`; initial working tree was clean.
Serial design pass 1 is recorded as BRD-01..08 in the architecture document.
No runtime defects are marked fixed by these documentation corrections.

Pass 2 reviewed the complete design and ledger diff. BRD-09..12 record four
additional corrections: vendor-viewer input bypass, media/control backpressure,
WebAuthn forwarding versus key export, and index-only provider evidence. These
are corrections to the specification; related runtime acceptance remains open.

Validation on the docs candidate:

- `node agent/scripts/check-roadmap.mjs`: exit 0; 61 workstreams, eight gates,
  1,169 preserved fragments, 130 existing MCP tools and two workflows retained.
- A one-off Node integrity probe compared the ledger and scope register to
  `HEAD`: all non-browser ledger data and preceding scopes unchanged; original
  browser phase IDs/owner workstreams retained; nine unique planned phases,
  ten research languages, six regional lenses and 56 source rows. New runtime
  implementation flags all remain false. Exit 0.
- The same probe checked 15 local document links for existing targets and 61
  external URL strings for valid syntax; it did not claim every external page
  was retrievable or that a provider's feature was live-tested. Exit 0.
- `git diff --check`: exit 0. Final staged diff is limited to the six browser
  research/roadmap documents. No runtime, dependency, lockfile, database or
  deployment configuration changes; no new runtime tests were appropriate for
  this documentation-only revision.

The broader PR's previously recorded failing Windows tests and commercial
acceptance gaps are not closed by these checks. Do not represent documentary
validation as a product, live-browser or GitHub Actions pass.
