# Browser supervisor signal shutdown

The Linux browser supervisor now exits0 after a service signal only when its
existing retirement path confirms `closed:true`. Previously that path could
retire the execution worker and release clean custody while the supervisor and
monitor remained alive because their IPC connection still had references.

The patch changes only `agent/src/companion/browser-installed-entry.mjs` in the
shipping graph. One production signal installer coalesces SIGTERM/SIGINT, waits
for an existing supervisor handoff to publish its clean journal and IPC message,
and leaves deferred, failed or unknown shutdowns alive. The service's production
closer retains the handlers through awaited host closure and any ongoing signal
retirement. An unconfirmed close keeps the service pending; it does not remove
the handlers or escape through an unhandled entry-point rejection.

The real IPC-child regression imports this same installer. Only the host cleanup
result is gated; supervisor handoff journal writes, IPC send, default exit and
child process lifetime are real. With the old handler extracted without a
behavioral change, the child reported `closed:true` and then failed to exit. The
corrected child exits only after the gate, preserves unknown/deferred states and
keeps handlers installed during the service-finally cleanup gap. Actual unchanged
`requestSupervisorHandoff` clean, deferred and unknown paths are exercised.

Windows x64 Node24.22.2 focused qualification: **19 passed, 1 explicit skip, zero
failures** across the signal regression, existing supervisor handoff/orphan tests
and package-entry test. Windows uses IPC to emit the signal event on the actual
child's production listener. The native POSIX SIGTERM case is present and skipped
on Windows; this does not claim native Linux signal or installed fleet acceptance.
The root-owned isolated Linux native test, package build, signed sequence5
publication, automatic delivery and installed main-only SIGTERM check are separate
gates. No systemd KillMode, OS policy, enrollment, foreground UI or live unit was
changed while implementing this patch.

The first wider run also retained an unrelated fixture dependency failure:
`WINDOWS_PROCESS_HOST_REQUIRED`. The new worktree had no ignored ProcessHost
binary. Copying the already verified unchanged QA binary, SHA256
`ffcb8f2a138300c17acf976e8b24cdebabd8d6b839e098487d835799b9683bef`, into the
ignored QA bin resolved it. No binary was rebuilt, no blocked helper was retried,
and no protected or installed component changed. The original failure and the
subsequent passes are preserved in the evidence.

Source-bound [evidence manifest](evidence/2026-10-30/fleet-browser-signal-shutdown/manifest.json)
records the exact production/test hashes and every original raw SHA256. Committed
test captures are derived copies: owner paths are replaced with `<OWNER_HOME>`,
line endings normalized and trailing diagnostic whitespace removed. Original raw
captures remain untouched in the operator output directory. This report records
source qualification, not installation or completion of the full fleet rollout.
