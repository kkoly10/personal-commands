# Mesh KVM cloud tools — October 28, 2026

Scope: SCOPE-076. This branch adds three explicit MCP tools for the owner's independently enrolled Windows Mesh relay. It does not call the ordinary Personal Commands device dispatch or turn a host safety rejection into another route.

## Contract

- `mesh.kvm.observe` takes an exact Personal Commands device UUID and stable request UUID. It calls the authenticated Mesh RPC for `ui.snapshot`, then `screen.capture`. The two observations are sequential. The target's current Full, Stop, Private, Disconnect, credential and native UI checks remain mandatory. A screenshot is model-visible only after the original PNG is read back through exact-path, SHA-256-bound pages and verified. A missing or oversized image is reported as unavailable, not as a successful visual observation. If capture fails after snapshot, the cloud suppresses all snapshot metadata.
- `mesh.kvm.act` permits only `ui.focus_app`, `ui.click_element`, `ui.focus_element`, `ui.set_text`, `ui.type`, `ui.key`, `ui.click_coordinates` and `ui.scroll`. It requires exact app, PID, window number and a stable request UUID. It checks the exact native app, PID and window but does not cryptographically bind an earlier observe receipt. It returns native delivery evidence and instructs the caller to reobserve the actual application outcome. Shell, administrative and arbitrary filesystem tools are absent from this surface.
- The sidecar generates `PersonalCommands\mesh-kvm-captures\mesh-kvm-<UUID>.png` under the Windows owner profile. When the caller omitted `path`, the cloud accepts only this normalized Windows path shape. An existing caller-supplied path must still match the capture reply byte-for-byte. Readback remains bound to the returned digest and path; a malformed path causes no read call.
- `mesh.kvm.read_capture` accepts only an existing generated capture path, exact device and SHA-256, and pages of at most 64 KiB. The sidecar rechecks owner controls and its live capture map. The client must assemble all pages and verify the complete PNG signature, size and SHA-256 before visual interpretation; a page alone is not visual proof. Oversized captures continue from the same original file without another screenshot.
- Ordinary recovery RPC uses native loopback port 48790; Mesh KVM uses a dedicated listener on 48791 for both device discovery and effect calls. KVM tools require that dedicated binding and do not fall back to 48790.
- The existing Mesh transport authenticates the exact device identity with a per-device HMAC, refuses absent/duplicate nodes, and preserves replay tombstones. The independent sidecar itself is a separate source and installation workstream. This branch alone does not establish that the sidecar is installed or listening.

## Local verification

Using bundled Node 24.19.0 in this isolated worktree, focused MCP/RPC/binding tests passed 34/34. The full cloud suite passed 415, skipped 12, failed 0. The cloud asset build passed. The tests include exact-device discovery without the device database, image MCP blocks, owner refusal propagation with snapshot suppression, input allowlisting and target binding, normal/KVM port segregation, generated-path positive/negative cases, read-only digest pages, and digest-page mismatch rejection. The 12 cloud skips remain the suite's existing environment-dependent skips.

## October 29 integration checkpoint

The owner Windows 10 device was observed online with Full Control and its independent 48791 KVM sidecar installed on the `6be8e21` agent release. ChatGPT now imports all three dedicated Mesh tool definitions. A fresh `mesh.kvm.observe` invocation failed before device dispatch with `Tool mesh.kvm.observe not found`: the production alias had moved from the immutable `6be8e21` cloud deployment to a later main deployment without the tools. This is a cloud publication mismatch, not evidence that the Windows listener or target policy rejected the call. The exact current main branch is being integrated into this source branch before canonical deployment; the immutable Mesh deployment must not simply replace newer main changes.

## Open acceptance

The canonical alias must expose all three Mesh tools from the integrated source and pass a new live owner screen image/input readback. Ordinary worker death/reconnect, reboot, and owner Stop/Private transitions remain separate live qualification. The cloud image assembly limit remains 2 MiB; larger original captures return a digest-bound continuation. The explicit read tool can page that same capture, but the client must verify the whole image before visual use.

## October 29 live acceptance

PR #71 merged into main at `15933f5db2fa7f7ddf56be496e6b8b75324a1b6d`. Production deployment `dpl_HfW1HJzJZzN69q5cdmv5Bzs9Et7Y` is READY, and the canonical alias resolves to it. Authenticated live `tools/list` returned 170 tools on `/mcp` and 18 on `/mcp/hub`; both routes include all three dedicated Mesh KVM tools. The earlier catalog/server mismatch is repaired.

From this ChatGPT chat, the owner Windows 10 device returned a digest-verified 1920×1080 PNG and a fresh accessibility snapshot through `mesh.kvm.observe`. `mesh.kvm.act` focused the exact Chrome window, then focused its visible search field; a new `mesh.kvm.observe` independently confirmed the search field was focused and returned a new verified image. A fresh `mesh.kvm.read_capture` returned a verified 64 KiB page of its generated PNG. The first read attempt against an older image returned `MESH_KVM_TOOL_DENIED`; a subsequent immediate read of a fresh image succeeded, consistent with the sidecar's five-minute capture lifetime. The Windows process list showed `MeshKvmHost` separate from the ordinary agent process. No raw screen image or field content is stored in this repository.

After a later supervised primary-worker restart and source handoff, a fresh independent Mesh observation still returned a verified 1920×1080 image while the primary reported Full and connected. This confirms recovery after that restart, but no image was taken during the worker's offline interval.

The owner device has not yet been deliberately tested with its ordinary worker stopped, across a reboot, or through live Stop/Private transitions. Those remain explicit acceptance items; the working live route alone does not prove every outage state. The prior paragraph under Open acceptance describes the state before this live checkpoint.
