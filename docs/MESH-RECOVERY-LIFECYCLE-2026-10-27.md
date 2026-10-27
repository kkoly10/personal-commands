# Mesh native recovery lifecycle: tested source, installed release remains open

## Correction

The prior cloud-device entrypoint attempted recovery-key provisioning only after the first successful announce. A transient failure could leave an otherwise connected worker without the recovery listener until restart. The new injected lifecycle retries failed provisioning after 30 seconds and refreshes successful credentials every five minutes. A cached authenticated loopback listener remains available during transient hub failure. Overlapping refreshes share one request, failed binds are cleaned up, shutdown cannot activate a late credential, and terminal authentication/revocation/supersession closes the listener and stops this worker.

The existing AgentRuntime, Stop/Private/Full authorization, exact-device HMAC, and effect journals remain authoritative. This is not a Mesh Windows service installer, a security-product bypass, a globally unified revocation system, or AI KVM when the Personal Commands process is dead. Recovery status explicitly does not attest provider connectivity.

## Executed checks

- Isolated Mac native and control builds completed. Source check: 460 JavaScript modules, exact dependency pins.
- Focused loopback plus lifecycle: 20 passed, 0 failed, 0 skipped.
- Full Mac agent suite: 1,032 passed, 0 failed, 162 explicit platform/runtime skips. Process receipt fb33dc6b-6414-460d-a472-35a4e9dd49f9 ended successfully at 2026-10-27T06:22:38.729Z.
- Exact lifecycle module and tests were SHA-256 verified on the actual Windows 10 PC, run with its bundled Node in a disposable temporary folder: 8 passed, 0 failed, 0 skipped. This tests lifecycle behavior with controlled fake listener/provisioning dependencies, not a production Mesh connection. The folder was reported absent after cleanup. Request 3e2762d3-7a5f-4095-b21b-f1fc379bfb56; process receipt 374dfb8b-58fb-41a6-a0d5-c7ff5a6e7b1e.
- The first Windows transfer harness stopped before writing files because PowerShell 5 wrapped the JSON array. After correcting the parser, the same hash-bound fixture passed. Both one-request transfer servers exited and closed; no persistent transfer listener remains.
- Initial lifecycle test import failed because the new implementation did not exist yet; retained as TDD history, not as an old-code behavioral reproducer.
- GitHub-hosted jobs for the preceding discovery PR did not start because of account billing/spending-limit restrictions; this is not a test failure or a CI pass.

## Actual endpoint blocker

Windows 10 was reachable through Personal Commands and retrieved the Mesh HTTPS portal with HTTP 200. Its Mesh service was initially running alongside a console copy. A later observation found the service stopped, System log event 7031 reporting unexpected termination, and no executable in the installed Kocre Recovery Agent directory, the user console-agent directory, or the old Mesh Agent directory. Their database and configuration files remained. SentinelOne services were running, but this investigation did not establish who removed the executables or retrieve a matching quarantine incident. Do not describe that cause as proven.

No Mesh reinstall, security exclusion, firewall change, service restart, native agent installation, or OS repair was performed here. Restore only after resolving that removal through the responsible security-management workflow or authoritative evidence of deliberate removal. Do not repeat raw installer commands while their outcome is uncertain.

## Preserve the installed repairs

Windows 10 runs d8e6b71a4c21f66cf178083e1d1910ec5713577d, which is not an ancestor of current main and includes Windows repairs absent from main. Replacing it wholesale would discard work. First reconcile only the necessary Mesh additions with that installed branch, retain its TLS/reconnect and maintenance changes, qualify the resulting native package, and test update/rollback. This PR does not claim that qualification.

## Release acceptance still open

1. Restore one authoritative Windows Mesh service after incident review; verify exact identity and reconnect across reboot.
2. Install the reconciled native bridge, verify its protected key provisioning and fixed loopback listener, and confirm no duplicate worker/session.
3. Prove authenticated AI observation, one bounded disposable UI/file effect, independent readback, duplicate refusal, outage recovery, and Stop/Private behavior through Mesh.
4. Qualify independent worker-dead recovery and phone human takeover separately; the same-worker loopback does not supply them.
5. Only after these gates pass should Kocre IT integration begin. No Kocre IT files were changed.
