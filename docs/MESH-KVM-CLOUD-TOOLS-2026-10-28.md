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
