# Windows signed-driver parser development installer — 2026-10-29

## Source and build

The versioned Windows development installer contains merged source
`a53ae0e5e3908fa91288a94591267b543f874961` (PR #76). Its companion
inventory contains 1,657 files with tree digest
`1f01f750a582bee902c4835dc7518cfa504d97d8d4693fd6ba6338cc5aa939e9`.
The Node runtime is 24.15.0. The source checkout was clean; its pinned
dependency lock and unchanged native C# source matched the previous disposable
Windows 11 canary. The four native helpers passed an actual extended preflight,
including a ProcessHost child launch. The installer was compiled with the
verified NSIS 3.12 on that Windows 11 computer.

`PersonalCommands-Setup-a53ae0e5e390-x64.exe` is 24,657,551 bytes, SHA-256
`be9531485010af759883fe1c4b92973ab243ae5fcb1ce3abcb8898a146b05c1c`.
It is an **unsigned development installer**, not a publisher-signed release.
The corresponding protected maintenance helper on Windows 10 is not changed by
publishing this file.

## Isolated native acceptance

The exact compiled executable ran `/S /STAGEONLY` into a new owned directory on
the disposable Windows 11 host. Independent `verify-windows-service.mjs`
readback passed for the staged 1,657-file companion and the same tree digest.
The staged parser's SHA-256 was
`c3715306cb35bd8da38a88c4ad42b440016bc9518ef7e1c6ac0c2b0617e1dea2`,
identical to the source checkout. The selected `Personal Commands Device` task
XML was unchanged, the candidate did not become its target, and no candidate
uninstall registration was created. The existing connected Windows 11 agent
was not replaced.

The PowerShell acceptance wrapper read `$LASTEXITCODE` as null after the NSIS
call and therefore exited with a harness error. Its task comparison passed;
independent stage, inventory, parser, and registration readbacks establish that
stage-only installation succeeded. The wrapper's null code is not reported as
a successful exit-code observation.

That wrapper was an ephemeral acceptance harness and was not shipped. The
shipped recovery script, `agent/scripts/repair-windows-connection.ps1`, already
uses `Start-Process -Wait -PassThru` and reads the returned process object's
`ExitCode` for NSIS staging. Future native NSIS probes should use that same
process-object check instead of assuming `$LASTEXITCODE` was populated.

The exact EXE was uploaded to the [versioned GitHub development prerelease](https://github.com/kkoly10/personal-commands/releases/tag/windows-development-a53ae0e-20261029).
GitHub independently reported the same asset size and SHA-256 digest; a separate
Mac download returned the same bytes. The old 6b29614 installer and a versioned
copy of its manifest remain available as rollback evidence.

## Web checks and remaining qualification

The local public download manifest/page select the exact new artifact. The
focused download suite passed 8/8. After installing both pinned web and agent
dependencies, the complete cloud/web suite passed 418/430, with 12 declared
skips and zero failures. Its first run had four fixture-loading failures from
missing agent dependencies in the new worktree; the complete rerun passed.

Windows 10 installed acceptance, protected broker update, actual driver
installation, reboot recovery, publisher signing and independent clean-machine
qualification remain separate. Publishing a website does not update either
computer's installed agent or its administrator-owned maintenance helper.

## Canonical publication verified

[PR #77](https://github.com/kkoly10/personal-commands/pull/77) merged at
`bb42e10c370b4f0546cc5f53fe2efe7aa453736d`. Canonical Vercel deployment
`dpl_3ySVtquofic7hcFcR8Gj4AH9k2sC` is READY and reports server source
`bb42e10`. At 2026-10-29 03:40:20 UTC, the canonical download page, current and
versioned release manifests, and exact EXE returned HTTP 200. The downloaded
EXE was 24,657,551 bytes with SHA-256
`be9531485010af759883fe1c4b92973ab243ae5fcb1ce3abcb8898a146b05c1c`,
matching the qualified artifact above.

The authenticated readiness endpoint returned HTTP 200 with the database
available. Authenticated `/mcp/hub` discovery returned 18 tools, including all
three Mesh KVM tools. This is actual canonical publication evidence. The
Windows 10 protected maintenance helper remains unupdated. The
[live driver and Mesh report](WINDOWS-RTWL-REPAIR-AND-CHAT-MESH-2026-10-29.md)
records the separately completed driver installation and the ongoing 22H2
upgrade, whose latest screen observation at 03:39 UTC still showed
**Installing 30%**.
