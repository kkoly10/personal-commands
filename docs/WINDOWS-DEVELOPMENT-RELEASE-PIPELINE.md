# Windows development installer release pipeline

This is a source-bound owner development workflow. It does not sign an installer, qualify Windows 10, activate a staged agent, update an enrolled computer, deploy a website, or claim a commercial release. Keep the previous immutable EXE and the current connection intact until later installed acceptance.

Run the pipeline on the disposable Windows 11 x64 build computer from a **clean checkout at the exact merged commit**. Use Node 24 with its matching LICENSE, NSIS 3, and Windows PowerShell. The `build` step requires the SHA-256-pinned protected-component baseline for that same Windows device, checks all 11 installed administrator-owned protected components and the ten protected PowerShell files in the candidate source, and proves `ProcessHost.cs` is the identical Git blob at the baseline commit. It runs locked `npm ci`, compiles the native helpers, retains the rebuilt `ProcessHost.exe` as a diagnostic, then copies the exact trusted installed `ProcessHost.exe` into the disposable source tree. It verifies this copied binary and all protected files in the prepared inventory, runs native startup preflight, builds and inventories the per-user service payload, prepares and independently verifies its executable tree, then compiles and hashes the NSIS EXE. It never modifies the live protected root. It refuses a dirty or different checkout, a changed baseline, missing administrator ownership, or an existing build root.

For the portable [NSIS 3.13 ZIP](https://sourceforge.net/projects/nsis/files/NSIS%203/3.13/nsis-3.13.zip/download), verify SHA-256 `ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8` before extraction, then verify `nsis-3.13\makensis.exe /VERSION` reports 3.13. The checksum `56581f90db321581c5381193d796fffcf2d24b2f8fed2160a6c6a3baa67f2c4f` in the historical TLS repair evidence belongs to NSIS 3.12 and must not be used to qualify a 3.13 download.

```powershell
$git='C:\Program Files\Git\cmd\git.exe'
$source=(Resolve-Path .).Path
# Supply the independently reviewed, merged source commit. Do not assign this
# from the checkout being built: a wrong checkout must fail this comparison.
$reviewedSha='PASTE_FULL_40_CHARACTER_REVIEWED_COMMIT'
$actualSha=(& $git -C $source rev-parse HEAD).Trim()
if($actualSha -ne $reviewedSha){throw 'The checkout is not the reviewed source commit.'}
$node='C:\Users\Komlan\Documents\New project\outputs\shared-fleet-node-v24.22.2\windows\node-v24.22.2-win-x64\node.exe'
$license=Join-Path (Split-Path $node) 'LICENSE'
$nsis='C:\Users\Komlan\PersonalCommands\qa\windows-installer-20261023\build-tools\nsis-3.13\makensis.exe'
$baseline='C:\Users\Komlan\Documents\New project\outputs\shared-fleet-release-readiness-20261030\win11-protected-components-1e73dad2.json'
# Pin this digest from the independently reviewed baseline record, never from
# the file being read during this build.
$baselineSha='42ceee36f01ebaa05c839fef6898a74bd442120a85ecbabfe42fca9d61d8ae63'
$deviceId='cdd440c8-12f0-4ef0-9dfe-f021f012c8cf'
$protectedRoot='C:\Program Files\PersonalCommandsMaintenance\S-1-5-21-1140182799-2732214060-109182170-1001'
$baselineSourceRepo='C:\Users\Komlan\Documents\New project\personal-commands'
$pipeline=Join-Path $source 'cloud\connection\scripts\windows-development-release.mjs'
$build=Join-Path $env:USERPROFILE "PersonalCommands\qa\release-$($reviewedSha.Substring(0,12))"
& $node $pipeline build --source $source --expected-source $reviewedSha --build-root $build --node $node --node-license $license --makensis $nsis --git $git --protected-baseline $baseline --protected-baseline-sha256 $baselineSha --protected-root $protectedRoot --baseline-source-repo $baselineSourceRepo --expected-device-id $deviceId
```

`build` writes `windows-build-receipt.json` next to the prepared package and installer, including the baseline digest, source Git blob, rebuilt binary digest and exact reused binary digest. It does not copy an EXE to the website. Stage in a fresh QA directory, with the existing device task still running. The stage command snapshots the selected owner control files and task XML, invokes NSIS `/S /STAGEONLY`, discovers the **actual** created root, verifies the full inventoried executable tree, all 11 protected rows and companion, then proves the task and controls are unchanged. Earlier NSIS evidence showed `/D` could be ignored, so the requested destination alone is never treated as proof.

```powershell
$stage=Join-Path $env:USERPROFILE "PersonalCommands\qa\stage-$($reviewedSha.Substring(0,12))"
& $node $pipeline stage --build-receipt (Join-Path $build 'windows-build-receipt.json') --stage-root $stage
```

Review `windows-stage-receipt.json`. Only then prepare the static publication files. This command rechecks the actual staged tree and candidate EXE, verifies the currently selected EXE remains byte-identical, copies the new EXE under an immutable SHA-bound name, and updates the development manifest and download page. A journal beside the build receipt lets a retry reconcile an interrupted copy or pointer update; contradictory files fail without overwriting them. An active publisher is identified by both PID and process creation time, so a recycled PID cannot block a later retry. It marks Windows 10, graphical installation and publisher signing **unqualified**. It writes `windows-publication-receipt.json` with `productionPublished:false`.

```powershell
& $node $pipeline prepare-public --build-receipt (Join-Path $build 'windows-build-receipt.json') --stage-receipt (Join-Path $build 'windows-stage-receipt.json') --public-dir (Join-Path $source 'cloud\connection\public')
```

Run the local cloud tests, review and commit the changed static files, and retain the external build/stage/publication receipts as qualification evidence. Then deploy through the normal reviewed web release path. After the canonical production address serves the new version, run the read-only HTTPS check. It fetches the entire selected EXE and previous EXE, checks bytes and SHA-256, and checks the live manifest and page. A stale deployment, missing rollback EXE, redirect, or changed bytes fails.

```powershell
& $node $pipeline verify-public --publication-receipt (Join-Path $build 'windows-publication-receipt.json') --base-url https://personal-commands-connection.vercel.app
```

Publication and stage-only qualification do not establish that an installed Windows agent updated or reconnected. A later, separately recorded installation must preserve the previous task and prove the running source, Full/Restricted selection, Stop/privacy controls and command/browser behavior on the actual target computer.
