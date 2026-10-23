# Private branding and capability comparison — October 20, 2026

Owner direction: defer public installation until Personal Commands is comparable to Remote Desktop Commander. Continue useful private development. No public submission, installer release, runtime installation, cloud deployment, permission change or main merge occurred in this continuation.

## Branding: completed changes and the remaining problem

**Later investigation:** The current private package is 1.0.5. A controlled 1.0.4 update with fresh image filenames still rendered default icons; 1.0.5 restores the canonical filenames. See [the focused logo investigation](PRIVATE-LOGO-INVESTIGATION-2026-10-20.md). The original 1.0.3 observations and evidence below are preserved.

The existing private app is now named **Personal Commands**, covering both computers. Its private package is **1.0.3**, with **Your computer, your command.** and the **Productivity** category. Its app ID and `.app.json` binding are unchanged. A fresh server download matched all four approved images and both skills byte for byte.

The visible logo is **not fixed**. The initial assumption that the previous update had retained the wrong image bytes was disproven: the downloaded 1.0.2 package already contained the approved PC assets. After the explicit 1.0.3 update and a full page reload, ChatGPT still renders a noneditable inline purple/yellow star SVG rather than a request for the PC image. Its available private-app editor exposes name, description and tool refresh, with no icon control. The Platform page exposes the separate public-submission flow; that flow was not used.

These observations establish that the packaged files are correct and the private presentation is still a placeholder. They do not establish the platform's internal cause or prove that custom private icons are universally unsupported. No hidden API, cosmetic DOM replacement, duplicate connection or public publication was used to conceal the issue.

The narrow builder correction supports explicit approved branding, consistent portable and compatibility manifests, unchanged registered identity, and truthful counts of changed icon bytes. Its default still preserves icons. Nine regressions pass, including conflicting mappings, preservation, already-correct icons and refusal to overwrite evidence. The original two red branding tests and subsequent green logs are retained. The independent server readback confirms the actual uploaded package. The asset verifier passed for all 63 canonical generated files.

Official package metadata and path rules: [OpenAI packaging documentation](https://developers.openai.com/plugins/build/plugins), [listing icon fields](https://developers.openai.com/plugins/deploy/submission).

## What was compared

The reference is the installed **Remote Desktop Commander** plugin. Its account reported the Mac **offline**, last seen 32 hours earlier, version 0.2.51. No live side-by-side timing or success-rate claim is possible from that state. This comparison uses its current exposed tool schemas and [official remote-service documentation](https://github.com/desktop-commander/remote-desktop-commander/blob/main/README.md).

Its documented setup uses an account-paired local process and hosted MCP connection; a plugin alone does not provide execution on a sleeping or powered-off computer. See [official setup](https://github.com/desktop-commander/remote-desktop-commander/blob/main/docs/SETUP.md).

| Area | Reference surface | Personal Commands observed state |
| --- | --- | --- |
| Files and terminal | File read/write/edit/search and process sessions | Fresh terminal and atomic Unicode-file outcomes verified on Mac and Windows |
| Multiple computers | Explicit device selection in tool calls | Both devices discovered; exact IDs retained for every probe |
| Office/PDF convenience | Format-aware reads, DOCX editing and dedicated PDF creation exposed | Current filesystem tools expose text/base64; richer workflows require programmatic/research execution and further integration |
| Advanced document correctness | Exposed features alone do not prove arbitrary document fidelity | Substantial narrowed research exists, but native Microsoft acceptance and broad installed qualification remain open |
| Setup and update experience | Documented command plus account pairing | Development companion and selector/rollback tested; finished private onboarding/account recovery and running-service handoff remain gaps |
| Recovery and long-term reliability | Not requalified live here | Previous scoped controls exist; a fresh MCP transport timeout was observed in this run |

**Overall capability parity is not qualified.** A larger tool count is not evidence of a more reliable product. Broader UI, browser, messaging and FaceTime surfaces in Personal Commands are additional capabilities; their presence does not close the practical Office, setup and reliability gaps.

## Fresh real-resource checks

Only nonce-owned disposable folders were used. On each computer, the installed Personal Commands tools:

1. Ran a native terminal command and created the owned folder.
2. Atomically wrote a 68-byte Unicode file, with overwrite disabled.
3. Read back the exact text, including Cotonou, Québec and an em dash.
4. Retrieved the completed write receipt.
5. Rejected a changed payload for the existing file with `TARGET_EXISTS`.
6. Independently read the actual bytes in Python/PowerShell and checked the unchanged SHA256 `43e7512b1f6b98665248549f939ed9c21b4fbea0dba9e8f0e05086856e3e39f6`.
7. Moved the owned folder to recoverable Trash/Recycle Bin.
8. Verified that its original location was absent.

One Windows cleanup-verification MCP request timed out. Readiness was healthy and its original request ID had no receipt at the reconciliation observation. A subsequent MCP receipt read succeeded. The same stable-ID read-only verification completed through the authenticated native-bound Personal Commands route, returning exit zero and actual absence. No file mutation was blindly repeated. The underlying reason for the transient MCP delivery failure is **unproven**; this is retained as a reliability finding, not erased by the final success.

## Existing Office research — historical evidence, not rerun here

The separate clean research worktree is at `9cb27c6`. Its retained continuation reports 537 research records and 514 baseline regressions, real existing-Word preservation, native XLSX pivot/cache refresh through a headless engine, and PDF form/flattening verification. Those are substantial reusable capabilities. Their source observers, actual rendered outputs and failure cases remain preserved.

They are not native Microsoft qualification, an installed general-purpose Office tool, or complete acceptance of all fifty requests. The retained map remains nine narrowed observed profiles and 41 NOT_RUN, with native Microsoft qualification zero. These historical counts were read, not rerun or added to today's passing checks.

## Next private priorities

- Integrate the tested Word/XLSX/PDF operations into the existing runtime and qualify normal user requests with actual reopen/readback/rendered outputs.
- Reproduce and diagnose transport interruption, wake/outage recovery and uncertain outcomes under realistic private use.
- Improve private setup/pairing and predictable installed-version changes without expanding permissions or introducing another workflow engine.
- Correct Windows installed-release provenance and continue cross-platform acceptance.
- Measure varied whole-task outcomes; preserve failed attempts and all fifty requirements.

Public installer, publisher/signing and public listing work are deferred by the owner. This is a prioritization change, not a claim those tasks are complete.

Raw outcomes, artifact paths and hashes: [private-branding-and-parity.json](evidence/2026-10-20/private-branding-and-parity.json). No unrelated research worktree files or original evidence were modified.
