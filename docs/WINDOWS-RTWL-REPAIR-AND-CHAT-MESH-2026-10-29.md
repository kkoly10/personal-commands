# Windows Wi-Fi driver repair and chat Mesh acceptance — 2026-10-29

Evidence checkpoint: 2026-10-29 03:40 UTC. Documentation base: main
`bb42e10` (includes the parser repair from PR #76, its installer publication
from PR #77 and Windows 10 password-input compatibility from PR #74). This report records the
owner-authorized repair on `DESKTOP-MROET3A` and the observations returned to the
active chat. Credentials, raw logs and screen images are excluded.

## Upgrade failure and driver repair

The October 27 Windows upgrade rolled back with `0xC1900101-0x4000D`.
Its rollback evidence records bugcheck `0x1D5` (`DRIVER_PNP_WATCHDOG`), with the
first parameter decoding to the UTF-16LE driver prefix `rtwl`. The live
`rtwlanu6` service and device inventory associate that prefix with the TP-Link
USB Wi-Fi adapter. This is a concrete driver lead; the retained
`setupmem.dmp` has not been analyzed, so an exact faulting call stack and the
exclusive cause of the rollback remain unproven.

Before changing the USB driver, the built-in Intel Wireless-AC 3168 connection
was brought online and made the preferred IPv4 route. An HTTPS request bound
to that interface returned HTTP 200 from Microsoft. Personal Commands command
execution and a verified Mesh observation continued over the resulting
connection. The existing `oem35.inf` driver package was exported and its nine
files were read back before installation.

The driver package was obtained from official TP-Link and Microsoft Update
Catalog downloads. The Windows 10 x64 payloads matched byte for byte. The
catalog signature was Valid and named Microsoft Windows Hardware Compatibility
Publisher; the INF advertised the exact device hardware ID
`USB\VID_35BC&PID_0108`.

| Check | Verified result |
| --- | --- |
| Exact device instance | `USB\VID_35BC&PID_0108\00E04C000001` |
| Previous association | `5001.19.128.1`, `oem35.inf` |
| Administrator operation | `win11-tplink-rtwl-1284-pnputil-20261029` |
| Installer outcome | Hash-bound Microsoft-signed PnPUtil completed with exit code 0; checked at approximately 02:25 UTC |
| Independent device readback | `Win32_PnPSignedDriver` at 02:25:49 UTC reported `5001.19.128.4`, `oem55.inf`, Microsoft Windows Hardware Compatibility Publisher |
| Connectivity readback | Intel alternate route returned HTTP 200; command execution and verified Mesh screen access remained available |
| Rollback material | Previous `oem35.inf` package export retained |

The staging ZIP SHA-256 was
`eb8b7a57d948b39df2dba2d334326bd888c5b06159baecbb67d7178a72af96a8`.
The INF, catalog and driver inputs were hash-bound in the administrator
operation. Installation is established by the actual device association
readback as well as the process result.

## Personal Commands defect found during repair

The typed signed-driver preparation path did not accept the valid
`CatalogFile.NT` directive used by this package. That parser defect was
independently reproduced and corrected in [PR #76](https://github.com/kkoly10/personal-commands/pull/76),
merged at `a53ae0e`. The correction handles x64/NT/generic precedence and
repeated `[Version]` sections while retaining catalog signature, exact hardware
ID and protected-path checks. Its native fixture passes all 11 assertions;
the [source repair report](WINDOWS-DRIVER-CATALOG-NT-2026-10-29.md) records the
complete local checks and explicit skips.

The earlier live typed-maintenance receipt returned zero steps and the generic
`MAINTENANCE_EXECUTION_FAILED`. It does not establish that the parser was its
only cause. The successful driver association above came from the separate
already-enrolled administrator PnPUtil operation. A source merge alone does not
prove that the protected maintenance helper has been replaced; that delivery
needs its own installed hash and readiness evidence.

The repaired development installer is now published through merged
[PR #77](https://github.com/kkoly10/personal-commands/pull/77). Its canonical
download and cloud deployment were independently verified; the
[publication report](WINDOWS-DRIVER-PARSER-PUBLICATION-2026-10-29.md) records
the exact bytes and deployed source. The Windows 10 protected maintenance
helper remains unupdated at this checkpoint.

## Current chat and fresh project chat

The active chat directly invoked the dedicated Mesh KVM tools against the
owner's enrolled Windows 10 device. At approximately 03:31 UTC it received a
verified 1920 × 1080 PNG, 450,844 bytes, with SHA-256
`7367d82d34393fd6d30e84d5125183aa1b1fa54a6f22f7f26005c2e66079b851`.
The image showed Windows Update reporting **Windows 10 22H2 — Installing 30%**.
This raw tool result establishes that the current chat could see the target
through the dedicated Mesh channel at that checkpoint. Earlier exact-window
focus and independent accessibility readback are recorded in the
[Mesh KVM live acceptance report](MESH-KVM-CLOUD-TOOLS-2026-10-28.md).

A [fresh project chat](https://chatgpt.com/g/g-p-6ad131c26f8881919232ac57cacf2316/c/6ae2af8f-93ac-83ea-b275-853387f4c66d)
was also opened and its visible response reported Mesh tool availability and
screen access. That visible response is a separate chat report. Its underlying
tool calls were not captured in this repository and do not replace the direct
verified PNG evidence from the active chat.

A further current-chat Mesh observation at approximately 03:39 UTC still
showed **Installing 30%**. The successful canonical cloud publication at
03:40:20 UTC preserved discovery of all three Mesh KVM tools.

## Remaining verification

The last confirmed OS inventory before this upgrade attempt was Windows 10
Pro 1909, build `18363.1556`. At this checkpoint the 22H2 installation remains
in progress. There is no claim that 22H2 or Windows 11 has finished installing,
that the prior upgrade failure has been eliminated, or that the new driver has
passed a complete upgrade/reboot cycle. The owner's requested outcome remains
an in-place Windows 11 upgrade retaining files and installed applications.

Reconcile the active Windows Update attempt before starting another installer.
After its outcome, independently read back the OS build, driver association,
ordinary command channel and Mesh observation. The earlier live KVM evidence
does not qualify screen access during a reboot, protected desktop, deliberate
ordinary-worker outage, or every Stop/Private transition.
