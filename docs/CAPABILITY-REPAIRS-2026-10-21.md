# Capability contract repairs — private candidate

Owner authorized a coordinated repair after the account-read routing audit. Baseline: `62d034c6ff7be775e804d70f4ddfedca7af1c26d`, existing branch `research/commercial-foundation-20261019`. No main merge, public distribution, permission expansion or real external communications. The separate research worktree and all fifty requirement digests remain unchanged.

## Source repairs and evidence boundaries

| Audit group | Implemented correction | Qualification still required |
| --- | --- | --- |
| CAP-01 | Current policy-derived readiness distinct from platform support and backend probes | Fresh installed device readback |
| CAP-02 | Correct source/cloud catalog; actual deployed catalog proved missing six document/dialog tools | Private server update and fresh host bindings; refresh alone cannot fix an old server |
| CAP-03 | Windows PowerShell and actual provider schemas/descriptions | Installed contract/readiness comparison |
| CAP-04 | Scoped Mail accounts/mailboxes/search/read and current draft readback with provenance | Incoming positive owned-mailbox native fixture; Windows account adapters remain unsupported |
| CAP-05 | Journaled move backup/reconciliation, staged verified copies, private archive creation/extraction and explicit overwrite | Actual installed outcomes; EXDEV preserves both originals but is not a cross-volume move implementation |
| CAP-06 | Streaming UTF-8, cumulative truncation, bounded original stream captures, raw NUL Git inventory | Installed long-output recovery; captures have bounded retention, no restart recovery |
| CAP-07 | Source-bound file/list/browser pagination, read_multiple aggregate budgets, skipped-search and PDF extraction diagnostics | Wider native AX identity and document-scale profiles |
| CAP-08 | Native Chrome window/tab identity and expected URL; Windows tab ID; observed URL readback | Installed target checks; Safari explicitly weaker, no arbitrary application-readiness proof |
| CAP-09 | Optional read-only final-state predicates, replay reobservation and historical-status labeling | Installed whole outcome; declared predicates are not general semantic understanding |
| CAP-10 | Atomic download state, corruption/unavailability diagnostics, transfer vs cancellation distinction | Installed owned transfer and recovery |
| CAP-11 | Explicit backend/feature matrix, source-bound reads and omitted column/empty-PDF diagnostics | New pivot creation, broader filtered/grouped/multiple-measure pivots, OCR, PPTX, arbitrary document editing and Mac native Microsoft Office remain open |
| CAP-12 | Separate pre-dispatch UTF-8 argument budget and post-execution oversized-result recovery metadata | Installed/cloud boundary acceptance; no claim of unlimited output |
| CAP-13 | Truthful overwrite/broad-executor effect annotations and narrow private reads | Actual current host catalog propagation |
| CAP-14 | Separate device, cloud, dispatch, result and final-target evidence | Physical owner-deferred G2, realistic soak, public signing/delivery and full commercial acceptance remain open |

## Protocol and adversarial work actually executed

Original audit is retained unchanged at `~/Documents/PC-Capability-Audit-20261021`. Repair red/green logs and owned artifacts are at `~/Documents/PC-Capability-Repairs-20261021`.

The seven-batch design challenge considered circular readiness, stale catalogs versus host cache, upstream rejection uncertainty, authorization-preserving account reads, transaction races, lost acknowledgments, pagination under edits, and misleading whole-product qualification. Current code reuses AgentRuntime, policy, coordination, task/idempotency journals and codec publication. No workflow framework or new authentication subsystem.

Retained original failures include six initial publication/output/history failures, readiness/contract and pagination cases, missing Mail read registration, task outcome failures, raw Git inventory truncation, oversize cloud diagnostics, and long single-line output recovery. Further actual-code challenges found and corrected:

- Terminal download state was visible before its final journal write: terminal status now follows persisted completion.
- Failed-copy preservation and directory merge needed independent byte/name checks: stage, freeze, verify and publish, retaining unrelated entries.
- A real ditto ZIP stored UTF-8 names without the UTF-8 header flag. Independent Python reopen returned a corrupted Unicode name. A narrow fix uses our captured filesystem as the filename oracle and patches only our own produced ZIP headers; payload bytes and CRC are independently reopened. External ambiguous ZIPs are not guessed. Original red ZIP retained.
- Bounded process lines needed recoverable original output: private, capped per-stream captures now page without rerunning the original command. Existing output protection and client ownership remain authoritative. Capture limits/expiry are explicit.
- New process captures exposed protected state inside a Git fixture: path authorization now covers every staging/index candidate. The positive 350-file oracle is unchanged and now uses a separate repository; a dedicated protected-root regression reproduces the actual missing refusal.
- Move reconciliation now verifies frozen payload/tree digests as well as inode metadata and preserves changed backups. Cancellation/stop is checked before move publication and source unlink.

A real source-owned localhost Chrome tab was navigated by native IDs; the independent HTTP server observed the exact request, and the owned tab/server were closed. A real unsent Apple Mail draft with nonce subject and Unicode body passed exact handle/body/recipient readback; only that matching fixture was removed and its absence checked. Nothing was sent. Account discovery read configuration metadata, not private message bodies.

## Newly executed checks (source checkpoint)

- Mac complete agent suite: **698 total, 675 passed, 0 failed, 23 skipped**, 0 cancelled (`candidate-04-mac-suite.tap`). Skips include absent optional fixture integration configuration and platform-specific checks, not hidden failures. Actual installed LibreOffice codecs were exercised by the backend/portable suites.
- Cloud suite: **72 total, 63 passed, 0 failed, 9 skipped**, 0 cancelled (`cloud-final-suite.tap`). Hosted skips are not current production database acceptance; no business database mutation.
- Additional cloud/Unicode/history/draft adversarial checks: 12/12 passed (`boundaries-first.tap`). Additional final combined affected set: 29/29 (`adversarial-final-01.tap`). These overlap the full suite and are not added to its count.
- Source syntax/dependency check: 324 modules, exactly pinned dependencies. Roadmap integrity retains 61 workstreams, 8 gates and 1,169 fragments. Documentary integrity does not close gates.
- Private registered-package updater tests: 9/9. Portable draft manifest validation passed; neither result claims Platform upload or branding display.
- Native Swift/C# sources are unchanged. Existing build/signature verification is used; no new native compilation or OS permission grant is claimed.

Intermediate failures are preserved. Candidate-02 had five missing QA evidence-directory errors, corrected by creating the owned evidence directory. Candidate-03 exposed protected-state staging (356 entries versus the intended 350); both the fixture separation and actual protected-path defect were fixed without relaxing the 350-file or credential expectations. Wrong-working-directory command errors are harness failures, not successful checks.

## Pending private rollout

This document records the source candidate, not installation. The final acceptance record must identify actual installed source/native composition, Full/stop state preservation, actual device outcomes, cloud catalog and host binding status, cleanup and rollback checks. No 10/10 or blanket commercial parity claim follows from these tests.

## Physical Windows first pass and narrow corrections

The actual Windows source suite ran through Personal Commands: 698 total, 623 passed, 3 failed, 72 skipped, 0 cancelled. Original log `windows-full-first.tap` is retained locally and on the Windows fixture. Corrections preserve the implementation architecture:

1. Readiness unit fixture expected the Mac-only AppleScript capability to be disabled on Windows; actual state correctly said unsupported. The policy-flag test now explicitly selects the Mac provider, leaving actual Windows unsupported behavior unchanged.
2. The long-output fixture put its entire 128,000-character expected body into a Windows command argument. It now generates the identical independently frozen body using a short repeat expression and requires exit code zero before testing capture. This avoids the Windows command-line limit without reducing the output-size or Unicode oracle.
3. Shared archive publication changed Windows existing-destination refusal from DESTINATION_EXISTS to TARGET_EXISTS. The Windows public error contract is restored; explicit overwrite and transactional publication remain.

Mac affected delta: 9/9 passed. The corrected complete Windows suite and final private release acceptance remain pending until recorded below.

The corrected Windows complete run narrowed to one remaining failure: 698 total, 625 passed, 1 failed, 72 skipped. Its retained ZIP test exposed a real integration regression: moving compression into a private capture had hidden that the requested destination was inside the original source. Shared publication now rejects source replacement/nested compression before capture; the native validator and refusal are preserved. A new portable regression retains the original source tree and proves the generator is never called. Affected Mac set: 19/19. Windows provider description now matches explicit overwrite/merge behavior. Complete final suites and installed acceptance follow this correction.

The private cloud catalog has been staged, checked and promoted at implementation 5365fb5; it serves 139 tools, including all previously missing document/dialog tools and the five narrow Mail reads. Authenticated readiness confirms the database is available. The first unauthed readiness probe returned the expected owner-authentication requirement, not a database failure. No business database migration or production business-data mutation. The initial staging attempt used the wrong project-root layout and failed before promotion; the corrected layout retained the existing project root setting.

Private plugin 1.0.6 upload was confirmed in the actual UI and fresh export. Its app binding and all skill/icon bytes match; the provider only normalized `./skills/` to `./skills` in the registered manifest. Existing permission selection was untouched. A fresh ChatGPT conversation independently returned the exact owned fixture text and source hash and reported all six requested bindings present. This verifies actual host exposure and an actual filesystem outcome, not every advertised tool. Conversation: https://chatgpt.com/c/6ad93413-42dc-83ea-9d4e-1f6486c070bf.

Final installed browser acceptance exposed one more selection ambiguity: I supplied `browser=chrome`; the Mac handler correctly required `Google Chrome`, but its schema had not declared the accepted names. The schema now lists the same fixed native application names the existing handler accepts, with an independent contract regression. No broader browser or permission restriction was introduced. Original failed installed call and red schema test are retained. The actual existing owned tab is reconciled before navigation; no second tab is opened merely to retry a read. Affected schema/target checks: 8/8 passed.

The final actual-code cache challenge reproduced two defects in the new capture implementation: same-length altered cache bytes could be returned as complete, and old cache files survived a prior runtime exit. Original red tests are retained in `capture-cache-original-red.tap`. Captures now compare actual bytes to the producer's incremental SHA-256 and check identity/length on append/read; missing/replaced files are never silently recreated. Next-start cleanup only expires reserved regular capture filenames, preserving unrelated files and links. Capture expiry does not terminate running processes or expire owner sessions; an explicit control proves that distinction. Affected tests: 20/20. No authentication, permission or emergency-stop mechanism changed.

Final actual HTTPS downloads on both devices independently matched the frozen 156,926-byte payload/hash, but exposed misleading progress: totalBytes was 24,938 compressed header bytes while bytesReceived counted decoded saved bytes. This is the fetch behavior documented in [Node's Undici issue 2514](https://github.com/nodejs/undici/issues/2514). Original installed receipts and three red regressions are retained. The design challenge required keeping decoded size enforcement, unknown running totals for encoded bodies, independently observed terminal totals, additive header provenance, and legacy history explicitly unspecified. The narrow correction separates declaredContentLength/contentEncoding, labels the decoded-byte basis, and publishes the actual saved size only after completion. Real localhost gzip/identity tests cover running progress, persisted readback and decoded oversize refusal; no live permissions changed. Old historical records are not silently rewritten.
