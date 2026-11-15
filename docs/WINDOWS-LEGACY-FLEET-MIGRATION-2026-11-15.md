# Windows legacy to fleet migration

The existing Windows 10 device has a paired, connected legacy task but no
`release-channel.json` or `fleet-updater/bootstrap.json`. The fleet cold
coordinator requires those files and cannot be the first migration step.

1. Build and verify a single successor source tree containing the Windows
   installer, independent installer handoff and watchdog, and cold adoption
   scripts. Publish the source-bound release and derive an exact-device signed
   offer for this device. Do not use the old worker's `app.install_file` for
   the first install: that copies the old handoff script.
2. Transfer the hash-bound successor installer to the owner computer. Invoke
   the **successor package's** `native/windows/installer-handoff.ps1` as the
   same Windows owner through the existing audited broker. Its silent update
   copies the installer and a bounded, repeating same-user watchdog into an
   independent scheduled task before dispatching the installer. The watchdog
   preserves exact task XML and owner controls. A start with unknown admission
   stays `recovery_required`; it does not blindly restart another executor.
3. Reconcile the handoff and watchdog receipts and read back the installed
   source commit, new process ID, same device identity, mode and fresh
   connection. A connected legacy worker with no fleet bootstrap is the
   expected **intermediate** phase.
4. Use the installed successor's `launch-windows-existing-fleet.ps1` with the
   exact-device signed offer. Its separate scheduled watchdog supervises the
   cold adoption. Read back `verified_supervised`, selected release source and
   digest, same device identity, Full/Stop/Private controls, and cloud status.

Native disposable Windows QA must prove the watchdog can enable and start a
same-user task at the target's actual RunLevel before the live first step.
The release archive must include the final scripts; a sidecar script does not
make an old immutable runtime fleet capable. A crash after `start_attempted`
may leave `recovery_required` even if the new worker did no work; this is a
deliberate unknown-admission boundary requiring reconciliation. The repeating
watchdog repeats for 24 hours with StartWhenAvailable and reports a terminal
failure if setup is still running after 23 hours. A machine that stays off
beyond the trigger horizon requires an explicit receipt and connection check
before any retry.
