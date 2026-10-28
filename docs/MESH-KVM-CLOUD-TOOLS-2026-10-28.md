# Mesh KVM cloud tools — October 28, 2026

Scope: SCOPE-071. This branch adds two explicit MCP tools for the owner's independently enrolled Windows Mesh relay. It does not call the ordinary Personal Commands device dispatch or turn a host safety rejection into another route.

## Contract

- `mesh.kvm.observe` takes an exact Personal Commands device UUID and stable request UUID. It calls the authenticated Mesh RPC for `ui.snapshot`, then `screen.capture`. The two observations are sequential. The target's current Full, Stop, Private, Disconnect, credential and native UI checks remain mandatory. A screenshot is model-visible only after the original PNG is read back through exact-path, SHA-256-bound pages and verified. A missing or oversized image is reported as unavailable, not as a successful visual observation.
- `mesh.kvm.act` permits only `ui.focus_app`, `ui.click_element`, `ui.focus_element`, `ui.set_text`, `ui.type`, `ui.key`, `ui.click_coordinates` and `ui.scroll`. It requires exact app, PID, window number and a stable request UUID. It returns native delivery evidence and instructs the caller to reobserve the actual application outcome. Shell, administrative and arbitrary filesystem tools are absent from this surface.
- The sidecar generates `PersonalCommands\mesh-kvm-captures\mesh-kvm-<UUID>.png` under the Windows owner profile. When the caller omitted `path`, the cloud accepts only this normalized Windows path shape. An existing caller-supplied path must still match the capture reply byte-for-byte. Readback remains bound to the returned digest and path; a malformed path causes no read call.
- The existing Mesh transport authenticates the exact device identity with a per-device HMAC, refuses absent/duplicate nodes, and preserves replay tombstones. The independent sidecar itself is a separate source and installation workstream. This branch alone does not establish that the sidecar is installed or listening.

## Local verification

Using bundled Node 24.19.0 in this isolated worktree, focused MCP/RPC tests passed 45/45. The full cloud suite passed 412, skipped 12, failed 0. The cloud asset build passed. The tests include exact-device discovery without the device database, image MCP blocks, owner refusal propagation, input allowlisting and target binding, generated-path positive/negative cases, and digest-page mismatch rejection. The 12 cloud skips remain the suite's existing environment-dependent skips.

## Open acceptance

Cloud deployment, ChatGPT connection metadata refresh, installed Windows sidecar, actual owner screen image/input readback, ordinary worker death/reconnect, reboot, and owner Stop/Private transitions require separate live qualification. The cloud image assembly limit remains 2 MiB; larger original captures return a digest-bound continuation without a model-visible image and cannot count as a completed visual observation. No live Mesh call was made from this source branch after the earlier host safety rejection of the generic Mesh RPC binding.
