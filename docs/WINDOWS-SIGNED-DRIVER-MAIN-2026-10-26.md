# Windows signed-driver maintenance qualification — 2026-10-26

## Scope and source

This branch reconciles the exact signed Intel chipset driver plan and protected broker updater with `main` at `a09a27ff4bef524c949cbab73438335c3451d502`. The candidate was carried by `5a26dfb2b0993ddcd6922f7533af0d68619ae098`. A fresh regression found that an already-revoked request could publish its first maintenance lease and dispatch; `53a1791b5bc5c402f7347063a307b80e50d3f40b` adds the missing authorization recheck immediately before dispatch. No original protected broker or driver was changed by this source qualification.

The plan limits its effect to the explicitly matched, signed INF/hardware set, preserves protected broker hashes and receipts, distinguishes attempted or uncertain effects from confirmed outcomes, and refuses to install the replacement broker without an administrator token. It is **not** general administrator execution and does not establish that the Intel device is the cause of Windows Setup rollback `0xC1900101-0x20017`.

## Red, correction, and green

- Reproduction against parent `5a26dfb`: `authority-red.log.gz`, one failed test, `Missing expected rejection` for an already-revoked request. SHA-256 of original uncompressed log: `5e0e9c9ff31ebb51f85e68d267662df4ac47195e0d957869ff04328203541757`.
- Corrected focused test against `53a1791`: `authority-green.log.gz`, 1 pass, 0 fail. Original log SHA-256 `7c960569122581b989a90cad0bce3078086c9ea03aee45a4d20cb38001dc0fb8`.
- First complete Mac run: 999 pass, 5 fail, 160 skip. Its failures were missing local native/control build artifacts in this fresh worktree. The first log is retained as `mac-first-red.log.gz`; no product source was changed to mask it.
- After `agent` native/control builds: 1,005 pass, 0 fail, 159 skip; retained as `mac-green.log.gz`. The `cloud/connection` suite: 304 pass, 0 fail, 12 skip; `cloud-green.log.gz`.
- The independent Windows 11 native test on the exact branch SHA parsed 12 PowerShell files, passed 17 signed-driver assertions, 11 orphan assertions, three interruption controls, 20 heartbeat replacements with zero temporary files, and five maintenance I/O behavior checks. It rejected the standard-user updater with `WINDOWS_ADMINISTRATOR_SETUP_REQUIRED` before installation. The first fixture invocation failed only because its caller omitted the declared output directory; its red and corrected receipts are preserved in `native-windows-qa.md`.
- A read-only probe of the existing Windows 10 protected broker completed with `elevatedObserved:true`, zero steps and unchanged broker hash `85fe5b4467e3abe5e5a391ceb8fb87542cb0aa9cbf581609bab92741c61b4a59`. This establishes compatibility for the probe, **not** that the new plan is installed or can currently execute there.
- After reconciling the merged remote-control and production-dispatch branches at `59b567a`, fresh complete suites again passed: Mac agent **1,005 pass / 159 skip / 0 fail** and cloud **338 pass / 12 skip / 0 fail**. Original uncompressed log SHA-256 values are `f5587fea33b1a9a47cf84989fc91445d2ed3770ee0a2a179f2dfe733f371abd2` and `1895b8e7fbe715a0b37085fae2316f55a4d81336d9f7598a963193ae2c7db126`, retained as `integrated-agent.log.gz` and `integrated-cloud.log.gz`.

Evidence files are in [signed-driver-main](evidence/2026-10-26/signed-driver-main/). The Windows 11 disposable checkout and output were removed after exact-path and reparse checks; an independent readback confirmed the owned fixture absent and a prior unrelated fixture preserved. The detached Mac red reproduction is likewise disposable and is removed after archiving its log.

## Delivery and remaining work

Draft [PR #44](https://github.com/kkoly10/personal-commands/pull/44) carries source qualification. The branch is not a Windows release: no published installer, installed broker, driver, or Windows Setup operation is claimed. Reconcile it with concurrent web/roadmap branches before merging. A legitimate administrator-authorized one-time installation of the protected updater remains necessary to add this new plan to the Windows 10 machine. Subsequent narrowly authorized maintenance can run through the installed broker without asking for a new UAC confirmation on every request. Inspect protected Windows Setup rollback evidence before treating the chipset driver as a root cause, then qualify Windows 10 22H2 and Windows 11 in-place setup with files and apps retained.

The future AI Mesh path must preserve the owner Stop and Private controls and exact target binding. A user-session Mesh connection alone cannot elevate Windows commands or grant administrator access.
