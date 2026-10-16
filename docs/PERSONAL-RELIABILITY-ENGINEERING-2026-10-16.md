# Personal Commands — reliability engineering implementation

**Date:** October 16, 2026 (America/New_York)
**Source branch:** `fix/personal-reliability-qa-20261016` (based on the existing identity/branding branch)
**Priority:** personal agent capability and Full-Control reliability; commercial features remain deferred.

## Implemented and verified in source

- A single-file `filesystem.read` text result is presented as `text` at the MCP boundary, without breaking the internal filesystem runtime or multi-file reads. This targets the observed empty UTF-8 response. A live ChatGPT tool re-test is required after installing the release.
- `system.storage` reports the user-writable `/System/Volumes/Data` instead of the misleading sealed macOS `/` volume. Exact-mount parsing rejects inconsistent output. A macOS-only test used real `df` output.
- `system.resources` returns RAM/swap, user Data disk space and a bounded top-process sample with explicit accounting limitations. It is read-only and does not kill externally owned Codex processes.
- `app.diagnose` reports exact app PID, main bundle and process state. `app.recover` can request resume/quit for an exact PID. Force-quit requires an explicit `force` flag and goes through destructive authorization; a request cannot impersonate local consent. The revised normal `app.quit` returns a confirmed-exit state or a documented failure, instead of treating an AppleScript request as proof of exit. Agent controls and system-critical app targets remain protected.
- Agent-managed Node/npm/npx/Playwright processes get an adjustable V8 heap cap; the ProcessManager bounds simultaneous owned sessions and samples each owned process tree's RSS. If an owned tree exceeds the configured threshold, only its process group receives a graceful signal, then a bounded escalation. Processes spawned independently by Codex, Finder, Terminal or another runtime are not automatically targeted. No guarantee is made for all native memory allocations or independent processes.
- The verified Trusted Owner process allowlist now permits Stripe CLI read-only version checks. Other Stripe commands are classified as unverified cloud writes and require target authorization; the existing process tool is not allowed to bypass trust rules.
- Owner Git trust supports a narrow, exact allowed-branch list in addition to exact canonical workspace and push URL. The existing Mac Control panel was extended with a local human-confirmed Git folder picker and confirmation. It preserves other grants, restricts to the current non-protected branch, and restarts/verifies the agent while preserving the prior Full/Restricted selection. AI UI tools remain blocked from the Control panel's approval controls.

## Verification

- Native Control Swift source type-check: PASS.
- Native Control app built and local code signature verified: PASS.
- JavaScript syntax/dependency check: PASS (152 modules).
- Roadmap/capability-registry consistency: PASS (105 staged MCP endpoints: 104 normal plus capability list).
- Expanded regression suite: **314 passing, zero failures or skips** before further integration.
- No production cloud mutations, payments, emails, protected deletion or remote Git push performed to earn a test count.
- All artifact changes are local source until a verified versioned release is staged and installed. The existing agent must remain authoritative and reachable during upgrades.

## Important outstanding acceptance

**G1:** Live Git approval UI still needs a real local owner confirmation and subsequent exact-branch push verification. Explicit force-quit approval handoff remains a high-impact action, not a routine button. Test frozen/hung apps without unsaved user work. Real iPhone/remote takeover and rollback remain unqualified.

**G2:** FS-0 through FS-9 require an end-to-end disposable full-stack exercise, including reversible development-only Vercel/Supabase environment changes after independent project verification; production changes are not authorized by this report. No unnecessary Vercel builds/previews.

**G3–G5:** Long-running task recovery, genuine two-client concurrency, reboot/sleep resilience, remote viewer, and 100+ distinct real-life tasks with >=95% measured supported-task success remain formal gate requirements. Passing 314 automated regression tests is not a substitute for these tests.

**Resource caveat:** Memory watchers in this release protect only processes started by the Personal Commands ProcessManager. A Codex-owned Next.js process consumed over 20 GiB in macOS's reported process-memory accounting during the prior incident; its recurrence would still need detection and a human-approved or explicitly scoped external-process recovery workflow.

**Rollback caveat:** An obsolete unbranded Control bundle was removed from legacy release `c1057d4`. That historical release is not a complete instant-rollback image. The current installed branded `ef0dd3d` release must remain untouched until the new release's health, Full-Control continuity and connection are proven.
