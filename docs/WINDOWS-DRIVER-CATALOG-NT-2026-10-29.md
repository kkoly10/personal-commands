# Windows signed-driver catalog directive repair — 2026-10-29

## Finding and correction

The protected signed-driver preparation helper only recognized `CatalogFile` and
`CatalogFile.NTamd64` in an INF `[Version]` section. The official TP-Link
`netrtwlanu6.inf` for the Windows 10 USB Wi-Fi device declares
`CatalogFile.NT = netrtwlanu6.cat`. Microsoft documents `CatalogFile.nt` as a
valid catalog directive in the [INF Version section](https://learn.microsoft.com/en-us/windows-hardware/drivers/install/inf-version-section).
The previous parser therefore classified this valid directive as
`MAINTENANCE_DRIVER_CATALOG_MISSING` before its driver-install step.

`Get-DriverCatalogName` now selects the x64 catalog in order:
`CatalogFile.NTamd64`, `CatalogFile.NT`, then undecorated `CatalogFile`.
It ignores catalogs declared only for another architecture, rejects duplicate
directives at the selected precedence and retains the existing protected-path,
catalog signature, exact hardware ID and association checks. It does not run a
vendor executable or modify driver signing.

Microsoft's [general INF syntax rules](https://learn.microsoft.com/en-us/windows-hardware/drivers/install/general-syntax-rules-for-inf-files)
also say that Windows merges entries and directives when an INF repeats a
section name. The first version of this repair inspected only the first
`[Version]` section. The parser now collects directives from every
case-insensitive `[Version]` section, applies the same platform precedence to
the merged directives, and rejects duplicate directives at the selected
precedence even when they occur in separate sections. It still excludes
directives in unrelated sections.

The earlier live maintenance receipt contained zero steps and a generic
`MAINTENANCE_EXECUTION_FAILED`; that receipt alone does not prove this was its
only cause. The source parser defect is independently reproducible. Confirm the
installed protected helper hash and actual live result before attributing the
whole earlier failure to this one defect.

## Local verification

- Mac: focused `node --test tests/windows-maintenance.test.mjs` passed 39, skipped
  five Windows-only tests; `npm run check` passed 505 JavaScript modules.
- Disposable Windows 11 (`DESKTOP-GK1O0VJ`): the source and fixture were copied
  to `C:\Users\Komlan\Documents\PC-Signed-Driver-Catalog-Fixture-20261029`.
  `Get-FileHash` matched the Mac SHA-256 values before execution. The first
  native fixture run caught incorrect .NET capture group indexing in the initial
  patch; after correction all eight initial selection/rejection assertions
  passed. A later red run against that source reproduced three failures for
  repeated `[Version]` sections. The amended source passes all 11 assertions,
  with `driverInstalled:false` and `installedBrokerChanged:false` explicit.
- The fixture covers the TP-Link `.NT` spelling, generic fallback, x64 and NT
  precedence, and rejection of x86-only, comment-only, duplicate and
  out-of-section directives. It also covers a catalog in a second
  case-insensitive `[Version]` section, x64 precedence across sections, and
  duplicate rejection across sections. It does not assert actual driver
  installation.
- Complete Mac suite before the repeated-section amendment, after installing
  the pinned `agent` and `cloud/connection`
  dependencies and building native/control helpers: `npm test` passed 1,232,
  failed zero, skipped 218 (1,450 total). The initial run had two fixture
  setup failures caused by the fresh worktree's missing cloud dependencies and
  local control build; both targeted reruns passed after setup, and the full
  rerun passed. Log: `/tmp/pc-signed-driver-catalog-fix-mac-20261029.log`.

## Protected helper delivery

Merging this source does not replace the administrator-owned helper already
installed on Windows 10. `agent/scripts/update-windows-maintenance.ps1` is the
first-party same-account administrator update transaction. Before replacing
protected source, it verifies enrollment, old hashes, Task Scheduler identity,
and the absence of unfinished maintenance jobs. It stages the new helper and
manifest, retains an administrator-owned backup and journal, stops and restarts
only the maintenance task, checks readiness, and restores old bytes if the
transaction fails. The ordinary Personal Commands agent is separate; preserve
its installed release and live connection, and independently read back both
the agent connection and protected broker after the update.

Do not launch that updater from `system.admin.exec`. An admin operation holds
`Global\PersonalCommands.WindowsMaintenance` during its child process, while
the updater requires the same mutex and refuses an active effect. It needs a
separate already-elevated local setup context. An unresolved protected job must
be reconciled before the update. The present PR does not update an installed
broker, install a driver or reboot either computer.
