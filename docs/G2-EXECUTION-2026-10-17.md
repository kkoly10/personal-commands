# G2 qualification continuation — October 17

> **Latest c1 result:** [Protected Preview acceptance](G2-PREVIEW-QA-2026-10-17.md) supersedes the earlier Preview blockers below. FS-9 is accepted for its representative workflow; G2, remaining FS-6/FS-8 scope, physical device checks and daily-use qualification remain open. Earlier phase results are retained as history.


## Authority, preserved work and branch reconciliation

The owner requested completion of FS-6, FS-8, G2, FS-9 and the distinct-task
benchmark, with adversarial passes. They subsequently selected Couranr LLC for
test resources and explicitly authorized an isolated QA area on the production
Supabase branch after free-project quota and paid-branch plan restrictions.
No business rows, production deployment or main merge is authorized here.

All 24 local/fetched origin branch refs were inventoried at candidate
`5eaeba16f6eb4ea67cbbb1bc105c09aef53e5d37`.
[Machine-readable reconciliation](evidence/2026-10-17/all-branch-roadmap-reconciliation.json)
records every tip, divergence and differing roadmap file. No branch contained
a roadmap file missing from this candidate. Separate signing/Keychain research
is preserved as historical work, superseded for ordinary personal activation by
the selected simple Full/Restricted UI. The preliminary stop branch's useful
diagnostics are already reconciled; its stale implementation is not merged.

Read the prior ChatGPT tasks **GitHub Code Fix Workflow**, **Full Stack Benchmark
Testing** and **Commercialization Research Comparison**, plus saved FS-6/FS-8,
FS-9, Mail and cloud evidence. Reuse completed Git conflict, HTTP retry/idempotency,
encrypted-variable rotation, Mail and local flagship results. Commercial research
is a separate direction, not authorization to expand this capability task.
The unrelated untracked Mail evidence stays untouched and excluded from commits.

## Reproduced defects and adversarial repair

Two isolated regressions failed before the fix: Git staged a generated credential
in an innocent filename; Mail created a composer for a selected `.env` attachment.
The shared bounded transfer inspection now checks Git candidates, exact index
blobs and Mail attachments before their side effects. It detects known credential
formats, private-key headers, explicit credential assignments and UTF-16 material,
password-bearing database URLs, and inspects bounded ZIP, gzip and ordinary USTAR data without extraction.
Errors never include credential bytes. Encrypted, unsupported, oversized or
uninspectable archives are refused rather than treated as scanned successfully.

Review of the proposed fix found and repaired two benign counterexamples:
deleting an old tracked credential must remain possible, and commits from a
subdirectory must scan the root-relative index blob. Regressions also cover
sanitized working copies hiding staged credentials, nested compressed material,
corrupt/encrypted/oversized archives, ordinary templates, publishable legacy anon
keys, symlinks and FIFOs. A second failing regression reproduced database URL and
quoted JSON credential exposure in model output; output and audit redaction now
cover these formats and structured recovery-code fields.
This remains an accident guard on semantic transfer paths, not a sandbox over
arbitrary owner-authorized shell programs or arbitrary encoded exfiltration.

## Cloud state

Official Supabase browser/CLI sign-in completed for the correct account. A real
query through the installed connected Mac terminal returned the expected constant
on `gotyqamdmjxadntkvhkk`; the old account/scope failure is no longer reproduced.
The separately quoted $0 new project failed free-project quota. The owner approved
the $0.01344/hour branch attempt; the provider refused it because branching requires
Pro. No branch or new billable project was created.

The owner then authorized the existing production branch's isolated test area.
Setup created only `pc_g2_qa_20261017` and its disposable login role. Anonymous and
ordinary authenticated roles have no schema usage; RLS is forced on the QA table.
The test role has zero readable tables outside this schema. The migration-history
count remains 541. A generated QA credential was stored only in the dedicated
macOS Keychain item; it is not a business credential. Hosted app and cleanup
acceptance are still in progress.

## Benchmark plan and accounting

The versioned catalog defines **100 distinct controlled engineering requests**:
12 data deliverables, 12 feature deliverables, 16 filesystem workflows, 16 Git
workflows, 12 process workflows, 12 HTTP workflows, 8 PostgreSQL workflows,
8 actual browser workflows, 2 cloud inspections and 2 real-project inspections.
Each has a separate task ID, artifact and expected result, declared before live
execution. A complete workflow counts once, irrespective of tool calls or test
assertions. Syntax checks and unit tests contribute zero tasks.

Record first attempts, fixes, retries, latency, handoffs, wrong targets and cleanup.
Do not erase failures when rerunning a repaired fixture. A controlled fixture
batch is not a longitudinal daily-use soak or proof of live phone/cellular,
sleep/wake, real upstream outage or reboot recovery. Those remain separately
required wherever the original gate specifies them.

## Executed benchmark and accounting

[Actual attempts](evidence/2026-10-17/g2-100-task-execution.json) retain **100 distinct
controlled requests, 99 first-attempt passes, 100 eventually completed and 101
attempts**. The single first-attempt failure was G2-097: the Vercel project-inspection
adapter read stdout while the CLI emitted project details on stderr. The adapter
now inspects both streams and rejects a nonzero CLI status. Its regression passed
and the real connected retry passed. The original failed attempt and original
catalog hash are retained. No unit-test assertion is counted as a benchmark task.

All 100 requests ran through the actual ChatGPT-connected Personal Commands Mac
tools on installed source `69f9711fd84c923f2be846ea06dd9de46ff972b4`.
[An independent artifact verifier](evidence/2026-10-17/g2-100-task-artifact-verification.json)
checked 100 persisted results and SHA-256s. A final recheck found no drift.
The eight browser cases used actual semantic focus/type/click and independent
server readback. The eight PostgreSQL cases used a disposable native local server.
The cloud cases inspected authenticated provider targets without deployments.
No wrong-target action or credential disclosure was observed within this catalog;
there were zero human handoffs inside it. The separate macOS Keychain handoff is
outside the catalog and is not hidden in these statistics.

These are small controlled engineering tasks with synthetic data, not a prolonged
daily-use soak or a certification of physical iPhone/cellular, reboot/login or
real provider-wide outage recovery. G5 remains open.

## Additional installed adversarial findings

- **Source generator false positive:** the proposed content guard rejected
  `password=randomBytes(32).toString('hex')` and an ordinary API-key reference.
  A failing regression and actual installed `git.add` refusal reproduced it.
  Source-file assignment inspection now distinguishes quoted credential literals
  from unquoted source expressions. A later Markdown-example counterexample was
  also reproduced live and fixed for unquoted call expressions; quoted and env-style
  credential controls still failed as intended. Recognized token formats, private keys and
  password-bearing database URLs still apply to every file type. A safe generator
  was staged and committed through the installed tools; a generated inline
  credential and a hidden staged credential were refused afterward.
- **Multiple app instances:** `app.recover` refused a known exact disposable Chrome
  PID because another Chrome process existed. Signal recovery now selects and
  rechecks that exact PID. The name-based Apple Events quit path remains strict.
  Actual SIGSTOP/diagnose/SIGCONT, native UI, input/click and independent server
  readback passed. The owner's original Chrome PID stayed unchanged.
- **Fresh Chrome page accessibility:** a new profile exposed browser chrome but
  no page fields. Requesting the exact application's Accessibility role activated
  the native page tree. The helper now makes this metadata read; it does not toggle
  a macOS permission or set undocumented attributes. A second fresh profile's first
  snapshot found its web area and field; Unicode input and real server readback
  passed. Chromium documents this lazy initialization in its
  [application implementation](https://chromium.googlesource.com/chromium/src/+/master/chrome/browser/chrome_browser_application_mac.mm).
- **Menu targeting:** System Events' old name selector resolved to original Chrome
  PID 46905 while the verified QA front process was 73686. No menu action was used
  to reproduce that wrong selection. The first repair safely refused a live reload:
  AppleScript had evaluated its PID query back into a name-based process object.
  The final repair retains the query as a reference and rechecks PID, frontmost
  state and window before clicking. An actual reload cleared the QA field and
  showed Ready on the same PID. Exact-profile Quit menus closed both disposable
  Chrome processes while preserving the original process.
- **Output variants:** Authorization/Cookie headers, Bearer text, hyphenated
  structured credential keys and additional private-key headers have regressions.
  Generated dummy values were redacted in real connected output. Independent byte
  scans found no dummy-canary matches in the returned object, audit log,
  idempotency journal or MCP stdout/stderr. This is bounded format coverage,
  not a claim that arbitrary encoding or authorized shell programs are sandboxed.

[Earlier transfer acceptance](evidence/2026-10-17/g2-installed-transfer-guards.json)
also records a safe visible Mail draft with its real attachment, followed by
Don't Save cleanup. No email was sent. The final negative Mail archive test was
refused before composer creation.

## Installation, tests and connection

### Changed files

Runtime repairs are in `agent/src/sensitive-material.mjs`, `output-boundary.mjs`,
`audit.mjs`, `app-process-diagnostics.mjs`, `tools/git.mjs`, `tools/mail.mjs`,
`tools/mac.mjs` and `agent/native/Accessibility.swift`. Regressions are in
`secret-transfer-content.test.mjs`, `reliability-qa-fixes.test.mjs`,
`native-semantic-depth.test.mjs` and `g2-benchmark-catalog.test.mjs`.
The versioned qualification adds `agent/benchmarks/g2-task-catalog.mjs`, the
`agent/benchmarks/g2-flagship/` app and lockfile, and the two QA fixture/setup
scripts `g2-browser-fixture.mjs` and `setup-g2-hosted-qa.mjs`. This report, the
roadmap ledger, SCOPE-013 and the linked evidence record the actual outcome.

**Installed executable source:** `c1a4d5edd71a4cdb3ee75da3b94e1d225d674673`.
Tree digest: `719ec8b7b6acc07faa5aebeb295864e8e48fa207599d1ade0bc93a5262e14cac`.
The immutable release has 1,728 inventory entries. The final source changes and
documentation are pushed only to `fix/operational-tool-hardening-20261016`.
No main merge or Vercel deployment was performed.

| Verification | Result |
|---|---|
| Final source unit/integration suite | 441 pass, zero fail/skip |
| Clean detached candidate suite | 441 pass, zero fail/skip |
| Same suite through real connected Personal Commands terminal | 441 pass, zero fail/skip |
| Standalone flagship app tests | 5 pass |
| Native Accessibility + Control Swift builds/signing | Pass; build hashes verified at staging |
| Disposable native stop/resume fixture | 17 checks pass; isolated state only |
| Source syntax/pins | 184 modules, exactly pinned dependencies |
| Roadmap validation | 1,169 preserved fragments, 61 streams, 8 gates |
| Release preflight/integrity | Pass; isolated runtime, filesystem/process and default restriction checks |
| Rollback tests | Pass, including failed verification restoring the prior service and failed rollback reporting recovery |
| Actual immutable rollout | Verified; rollback protection retained, no live rollback needed |
| Current installed MCP | Fresh remote health and local tools/list pass; 110 tools and 110 client bindings |

[Final installed acceptance](evidence/2026-10-17/g2-final-installed-acceptance.json)
records the actual UI: **Full Control is enabled**, **Running — no local emergency
stop or abnormal safety hold**, Resume disabled. Full Control's preference digest
is unchanged. No live Stop or Resume button was clicked. Physical button acceptance
remains owner-deferred; isolated native fixtures do not count as that acceptance.

[Controlled tunnel restart](evidence/2026-10-17/g2-tunnel-restart-recovery.json)
changed the tunnel PID while keeping the agent PID. An initial short readiness
observer did not qualify recovery, and an early remote read was canceled while
waiting. A later fresh remote health call succeeded, with healthy control-plane
and response delivery. The observation window gives an approximately 107-second
upper bound, not an instant-recovery claim. This did not simulate a provider-wide
outage or prove sleep/wake, phone or reboot behavior.

## Hosted production-branch isolated area and exact handoff

The owner explicitly authorized the production branch's isolated area after the
provider refused project/branch creation. Existing authenticated CLI access now
works for the intended Couranr LLC project. Through the real connected terminal,
a synthetic row was inserted, read, updated, verified and deleted in
`pc_g2_qa_20261017.tasks`. Independent postconditions show zero QA rows, zero
readable tables outside the QA schema for its role, no anonymous/authenticated
schema usage, and the unchanged migration count of 541.
[Hosted checkpoint](evidence/2026-10-17/g2-hosted-isolation-checkpoint.json).

The app-native TLS/CRUD/browser test **has not run**: its launcher is waiting for
macOS Keychain access to the newly created **test-only** item
`com.personalcommands.g2.qa`. Computer Use explicitly denied access to
SecurityAgent; no alternate route was used to enter a password or approve it.
The owner confirmed they are away from the computer. This is an actual local
permission handoff, not a failure of the MCP connection or the authenticated CLI.
When present at the Mac, the owner must enter their Mac login password in that
specific popup and click Allow. Then resume the waiting local app, verify real
TLS/CRUD, browser behavior, idempotency, invalid input and independent database
postconditions. Do not repeat the completed 100-task catalog or cloud rotation.

The earlier no-Vercel-deployment instruction still applies. After successful local
hosted-app acceptance, prepare the exact reviewed Preview on `qc-preview`
(`prj_PRNuWFLH0k8KE63m9D8HAAQ6JR02`) for explicit owner approval. No deployment,
production domain, plan upgrade or other business-data write is authorized here.

## Cleanup, preserved work and remaining acceptance

Both disposable Chrome processes and the browser fixture server exited; the local
PostgreSQL server stopped after confirming zero task schemas. The safe Mail draft
was discarded and the negative Git index fixture was unstaged. Raw QA artifacts,
failure/final logs and screenshots are retained privately. The unrelated untracked
Mail evidence remains untouched, SHA-256
`c5a382ecf6ff3f2a40d25eb2a47805cf58b2384ef948fd11a45b254f4f6d28ef`.
Old immutable releases remain available for rollback.

**Cleanup is not fully complete:** the hosted QA schema/table, disposable role,
dedicated Keychain item and permission-waiting launcher remain for the pending
app-native test. After acceptance, remove only those exact QA resources, verify
their absence and the unchanged migration count, and remove any separately
authorized QA preview/variables. No billable project/branch was created.

G2, FS-6, FS-8, FS-9, QA-03 and G5 remain **OPEN / LIVE_PARTIAL**. Outstanding
criteria include the app-native hosted integration and approved preview, sensitive
Vercel value verification inside a deployment, real phone/reboot/login acceptance,
real upstream outage, true Chrome crash/tab restoration and prolonged daily use.
The harmless quoted-heredoc classifier false positive remains documented; this
execution did not weaken the destructive-command safeguard. The earlier stop
incident's proven QA path defects and suspected historical writer remain as
documented in [the incident report](UNEXPECTED-KILL-SWITCH-INCIDENT-2026-10-17.md);
no new writer-PID evidence or new human Stop action is claimed.

## Later QA continuation — b1

The owner's follow-up asked to execute QA and G2/FS-9. The installed agent remains
`c1a4d5edd71a4cdb3ee75da3b94e1d225d674673`, healthy in Full Control with no stop.
This continuation changes the existing benchmark app and its QA fixtures, not
the installed MCP runtime, authentication model or business applications.

### App repairs and live local acceptance

Four failing API regressions exposed JSON null/non-object payloads returning 503,
invalid UUID shapes reaching PostgreSQL, unsupported methods parsing bodies
before returning 405, and platform-preparsed bodies bypassing the size bound.
The repairs validate object shape and UUID type/groups, enforce the same body
bound, and reject unsupported methods before parsing. Input errors no longer
masquerade as database outages. The old browser also generated a new operation
key after an ambiguous POST reply, admitted double submits and surfaced update
failures as unhandled rejections. Regressions against that old HTML failed.
The corrected form reuses its key, prevents concurrent form submission, displays
update failures and keeps pending synthetic requests in tab-local storage for
explicit retry after a reload. It does not auto-submit recovered state.

**Final verification through the connected Personal Commands terminal:**
441 agent tests and **16 app tests** pass, zero failures/skips; syntax/pin checks
cover 188 modules; roadmap validation still preserves 1,169 fragments.

[Local adversarial evidence](evidence/2026-10-17/g2-app-local-adversarial-qa-b1.json)
records nine real HTTP/PostgreSQL scenario groups: validation, method/body
contracts, actual SQL parameter binding, replay/conflict, eight concurrent retry
requests producing one row, updates, committed-response loss and independent SQL
counts. Real native browser input/click tests separately verified a lost reply
followed by a same-key retry, visible update failure and successful retry.

The first local HTTP attempt rejected a stale fixture lacking its local-mode
header before test writes; it passed after restarting the fixture. One browser
reload attempt was inconclusive (empty form, retry not submitted), and a second
network-close case produced a same-key retry before manual action. Neither was
claimed as the desired manual reload pass. A deterministic final case returned
**503 after a real 201 database commit**, reloaded the exact SHA-256-verified HTML,
retained the pending title/key, and completed an explicit retry with database
status 200 and **one row**. Those failures and distinctions remain in the evidence.
The final app code has additional regressions for reload persistence, unavailable
storage and malformed saved state. When tab storage is unavailable, only ordinary
in-memory retry persistence is promised.

All of these database-dependent app checks used the owned **local PostgreSQL
UNIX socket**, not the production Supabase project. They do not close hosted
TLS/app-native acceptance or authorize a Vercel deployment. No tasks were added
to, or recounted in, the already completed 100-request catalog.

### Actual Chrome crash and recovery acceptance

[Crash evidence](evidence/2026-10-17/qa03-owned-chrome-crash-restore-b1.json)
records two actual SIGKILL crashes of an **agent-owned process session** in its
disposable Chrome profile. Ownership-checked `process.terminate` was used; no
arbitrary app force-quit override or emergency-stop action was used. The original
user Chrome PID 46905 stayed running. QA Chrome changed PID 96499 → 96687 → 96972.
Both recoveries used the observed semantic Restore button after startup exposed
New Tab/Restore pages. The startup flag alone did not restore crashed pages.
Both QA tabs returned; the second cycle also restored an unsubmitted synthetic
form draft and the completed database task. Input, submit, update, error recovery
and exact-PID menus worked after recovery. This supplies the previously missing
controlled crash/tab/state evidence, without claiming every site's state or a
universal automatic browser recovery guarantee. The primary Chromium
[session-restoration tests](https://chromium.googlesource.com/chromium/src/+/HEAD/chrome/browser/sessions/session_restore_browsertest.cc)
document the startup restoration behavior; the results here are observed on this Mac.

### Cleanup and remaining handoff

All owned QA Chrome processes/helpers exited, the local HTTP fixture stopped,
its QA schema was independently verified absent, and the local PostgreSQL server
stopped. Failure/final logs and fixture artifacts are preserved privately. The
unrelated Mail evidence remains untouched.

The hosted launcher again waits on the specific `com.personalcommands.g2.qa`
Keychain permission; port 61927 is not serving. Computer Use denied access to
SecurityAgent, and the pending local owner action has not been completed. The
hosted QA schema/role/item remain for that handoff. G2 and FS-9 remain open until
the hosted app, permitted preview and cleanup criteria are met. Phone/reboot,
provider-wide outage and daily-use soak remain separately unqualified. No new
deployment, main merge, paid resource or production business-data write occurred.

## Latest hosted continuation — b2

[Hosted QA report](G2-HOSTED-QA-2026-10-17.md) and
[evidence](evidence/2026-10-17/g2-hosted-native-acceptance-b2.json) supersede the
pending hosted-app/Keychain handoff above. The actual app passed verified TLS,
hosted CRUD, eight-way idempotent concurrency, split-Unicode HTTP, real browser
input/update/reload and independent database readback. The QA role's outside
table query was denied with 42501. Missing CA trust, transient post-rotation
authentication handling and a reproduced chunk-decoding defect were repaired.

441 agent tests, 23 app tests, both native builds, 17 isolated native transaction
checks and installed release preflight pass. The executable agent remains c1a4d5e;
the new changes affect the benchmark app/fixtures and reports. Full Control,
connected tools and the running installed UI remain verified, without a live
Stop click or authentication-UI automation.

Hosted QA schema/role and the obsolete dedicated Keychain item are now removed;
both CLI and independent Supabase readback confirm cleanup and migration count
541. No test server or managed QA session remains running. An old SecurityAgent
overlay may still require the owner to choose Deny; its old requestor and item
are absent, and approving it is unnecessary. A fresh test-role credential was
generated/injected in memory through the authorized management path; no old
Keychain value was read or ACL changed.

The protected qc-preview artifact is prepared and dry-run only. The pending
explicit preview request has not been answered, so the prior no-deployment rule
still applies. G2/FS-9 remain open, as do separately unqualified phone/reboot,
provider-outage, individual tool/state coverage, harmless heredoc classifier and
daily-use acceptance. The existing 100-task accounting is unchanged.
