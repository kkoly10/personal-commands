# Generic signed Windows driver maintenance — SCOPE-070

## Purpose and boundary

The owner requested one legitimate local administrator broker update, followed by authorized signed-driver installations without another UAC prompt or a broker source release for every package. This source change preserves the owner-enrolled broker, Full/Restricted, Stop and Private controls. It does not add arbitrary elevated shell, run OEM installers, turn off Windows driver signing, force a lower-ranked driver, reboot automatically, or install a driver in this research checkpoint.

The previous `signed_driver_install` accepted only one Intel ZIP digest, three hardware IDs and two INF paths. That protected list made the already enrolled executor unable to repair a different device without another source update. Its `pnputil /add-driver ... /install` operation could also update **any** device matching the INF, even when the request named one device. Microsoft documents that broad behavior at [PnPUtil command syntax](https://learn.microsoft.com/en-us/windows-hardware/drivers/devtest/pnputil-command-syntax).

## Design and adversarial challenge

The authenticated request still freezes the exact canonical local ZIP path, SHA-256, relative INF path, hardware ID and hostname. The administrator-owned worker independently revalidates its fingerprint and target; reads at most 64 MiB of source ZIP; rejects symlinks, traversal, duplicate names, oversized entries and special files; extracts into protected task storage; and checks that the package's catalog has a trusted Windows Hardware Compatibility Publisher signature. Windows itself validates catalog membership, INF grammar and driver rank when it installs a package. [Microsoft's driver-store documentation](https://learn.microsoft.com/en-us/windows-hardware/drivers/install/driver-store) describes those OS checks.

The initial proposal merely removed the hardcoded allowlist and retained PnPUtil. Adversarial review found that an INF with several model IDs could change other devices. The correction uses the fixed [UpdateDriverForPlugAndPlayDevicesW API](https://learn.microsoft.com/en-us/windows/win32/api/newdev/nf-newdev-updatedriverforplugandplaydevicesw), bound to a unique present hardware ID and the captured instance ID. It uses `INSTALLFLAG_NONINTERACTIVE`, never `INSTALLFLAG_FORCE`, and returns reboot-needed status without rebooting. The protected process host owns the helper's lifetime. A failed, interrupted or uncertain attempt is retained and is never retried blindly.

The implementation challenge checked request mutation, wrong hostname, missing/duplicate/disabled PnP target, a model ID appearing only in an INF comment, ZIP traversal, source/certificate mismatch paths, receipt omissions and false completion, and code execution outside the fixed helper. It also checked a second arbitrary digest and USB model to show the broker no longer requires per-package source changes. The helper's P/Invoke compiled on the actual Windows 11 machine without calling the driver API. No elevated or driver effect was used as a test fixture.

The Windows API targets one **hardware ID**, not an instance handle. A second instance could arrive between final preflight and the OS call. The worker verifies uniqueness immediately before dispatch and refuses ambiguous inventory; it cannot eliminate that final OS race. Its final readback must identify the captured original instance and source INF, or it reports an unconfirmed effect. Hardware changes that need more than a signed INF, interactive vendor software, firmware/BIOS updates, a low-ranked driver forced over an existing driver, or reboot-to-healthy cases are outside this plan. A signed package can still be defective; driver changes can interrupt network/video/storage. An unresolved attempted driver remains a deliberate reconciliation gate rather than permission to retry blindly.

## Executed checks and delivery state

- Mac focused maintenance suite: 38 passed, 0 failed, 4 Windows-only skipped.
- Disposable Windows 11 native fixture: eight changed PowerShell files parsed with zero errors; fixed P/Invoke compiled; 15 synthetic binding, input, ZIP and Stop controls returned true. `driverInstalled:false`, `installedBrokerChanged:false`.
- Full Mac suite, repository checks, exact source SHA and final cleanup are recorded in the PR handoff after completion.

This is source plus disposable native verification. The current Windows 10 broker and installed companion have **not** been updated by this branch. The one-time legitimate Windows UAC for the broker update remains a separate installation step. A successful signed-driver fixture does not prove that a particular Intel driver caused Windows 10 Setup's prior rollback or that Windows 11 upgrade is ready.
