# Remote Windows service installation transaction

The October 26 Mesh enrollment incident exposed a missing first-party path for
third-party service installers. `app.install_file` has a receipt-based handoff
for Personal Commands self-updates, but Mesh was launched with raw
`shell.exec` and `Start-Process -ArgumentList '-fullinstall'`. The installer
was launched twice before the first effect was reconciled. SentinelOne later
isolated the endpoint; its exact policy trigger is still unverified.

## Immediate source guard

Cloud dispatch and the Windows AgentRuntime reject literal `-fullinstall`
before dispatch on raw `shell.exec`, `terminal.exec`, `terminal.app_run`,
`terminal.input`, `process.exec`, `process.start` and `process.input`.
The cloud guard protects an older installed agent once the
hub release is published; the local guard protects direct native calls after
the agent release is installed. This catches both observed invocations,
including those using different operation IDs. It does **not** make arbitrary
shell execution a sandbox: a script file, encoded command, changed flag, GUI
installer or another tool may still start an installer. Operators must treat
service installation as a separate transaction. Neither guard affects an
already submitted command, and the cloud guard has no effect until published.

## Required first-party transaction before Mesh enrollment resumes

1. **Immutable identity.** A request supplies a stable operation ID, exact
   device ID, target service identity, installer SHA-256 and source/publisher
   provenance. It cannot silently change any of those on retry. Verify the
   artifact hash on the endpoint immediately before staging and immediately
   before execution. A successful download or `Start-Process` PID is not an
   installation result.
2. **One target-wide attempt.** Persist a per-device, per-service reservation
   before dispatch. Reject another operation ID for that target while any
   prior attempt is prepared, running, completed but unverified, failed after
   launch, or has an unknown outcome. A new client or agent restart must see
   the same reservation. Do not let a lease timeout turn an attempted effect
   into permission to launch again.
3. **Independent recovery path.** Before changing a remote access service,
   establish and verify a route that survives loss of Personal Commands and
   the service being installed. Record how to reach the device and its
   security-management owner. If endpoint protection isolates the network,
   removing the installer may not restore access; its administrator must
   review and release isolation through the supported console.
4. **Baseline and postcheck.** Record service state, current remote-agent
   heartbeat, DNS and HTTPS reachability, local network policy, and a
   known-good rollback artifact before launch. After the single launch,
   reconcile its durable receipt, service binary/hash, actual service state,
   Personal Commands heartbeat, browser network reachability and the
   independent remote path over an observation window. A zero installer exit
   code alone cannot mark the endpoint healthy.
5. **Unknown means hold.** On lost response, process timeout, reboot, host
   disconnect, or contradictory receipt, return an unresolved result and keep
   the target reservation. Use read-only local or independent-channel probes
   to reconcile. Do not create a new operation ID or run a second installer
   merely because the first acknowledgement is missing.
6. **Rollback and promotion.** The staged rollback must target only the newly
   installed service, preserve old device identity and logs, and be run over
   the independent path. Review endpoint-protection events before clearing an
   isolation. Promote from a disposable Windows host to one real machine only
   after service, network, reconnect and rollback checks are observed. Keep
   the other device untouched until that gate passes.

The Windows 11 laptop has Mesh/Tactical processes but no observed SentinelOne
agent. It is useful for installer correctness, not proof that the Windows 10
endpoint's SentinelOne policy will accept the installer. That policy needs its
administrator's incident evidence and a compatible canary before promotion.

This contract is not an implemented Mesh installer or a claim that the
isolated Windows 10 desktop can currently be reached. A later implementation
must be exercised on a disposable Windows device and its exact installed
release verified before any production enrollment.
