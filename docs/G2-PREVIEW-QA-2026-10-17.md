# G2 / FS-9 protected Preview acceptance — October 17 (c1)

## Result

**FS-9 is accepted for the representative workflow. G2 remains OPEN.** The
owner authorized the prepared non-production Preview. The same hosted task app
passed feature repair, local tests, a Git branch/commit, a Development-only
variable lifecycle, direct authenticated Supabase access, protected deployment,
browser/API/database verification, deployed log inspection and exact cleanup.

[Machine-readable evidence](evidence/2026-10-17/g2-preview-acceptance-c1.json)
records failures as well as final passes. Earlier local/hosted executions remain
preserved in the [b2 report](G2-HOSTED-QA-2026-10-17.md). This result adds no tasks
to the existing 100-task catalog and does not certify daily-use reliability.

## Actual defects and recovery

1. A branch-scoped write-only Vercel Secret was refused because the disposable
   local QA branch was absent from this project's connected repository. No
   project Secret was created. The authorized Preview used **single-deployment
   encrypted runtime configuration** instead. Variable names alone were CLI
   arguments; values reached the child through its environment. The runtime
   returned the SHA-256 digest matching the generated canary. This proves that
   encrypted deployment configuration was consumed; write-only project Secret
   runtime consumption remains a separate FS-6 limitation.
2. Vercel blocked the first deployment because the disposable Git commit had an
   automatically generated `.local` author address. The authenticated Vercel
   identity, public GitHub profile and existing production commit metadata
   independently matched the owner's supplied email. Only that QA repository's
   local author metadata was corrected. No account role or protection changed.
   A GitHub `user/emails` lookup lacked scope; no broader scope was requested.
3. The first usable deployment returned **503 for malformed JSON**, despite
   passing local stream-parser tests. Vercel lazily parses `req.body` and throws
   its own error with `statusCode: 400`. A regression failed with 503 before the
   fix. The handler now normalizes 400/413 only at that body-getter boundary;
   database errors remain generic 503. Both new regressions pass, and the real
   repaired deployment returned 400 and 413 respectively. Vercel's
   [native helper source](https://github.com/vercel/vercel/blob/main/packages/node/src/serverless-functions/helpers.ts)
   supports this diagnosis.

Three deployment records were created: one author-blocked, one usable before
the parser fix, and the final repaired Preview. All three were removed. No
attempt is hidden as a first-try success. The final database credential passed
verified TLS 1.3 after one bounded same-credential `28P01` retry; the earlier
pooler-cache explanation remains a supported inference, not proven history.

## Deployed acceptance

Final disposable source: `73b126bb2ff88aabc4b853aead5bc3fa1e1a3d16`.
Final Preview: `dpl_7Dj8oz17uniLebXsCZ6Rbz4hpAop`, now deleted.
Project/team: `qc-preview` / `komlan-kouhikos-projects`.
Supabase: `gotyqamdmjxadntkvhkk`, private schema/role `pc_g2_qa_20261017`.

- Existing Vercel Authentication refused the anonymous request. The user's
  authenticated Chrome session loaded the app. Protection stayed enabled.
- Ten deployed HTTP scenario groups passed: target/canary identity, invalid
  types, malformed/oversized bodies, method refusal, replay/conflicting payload,
  actual concurrent requests, update persistence, private-path refusal and final
  readback. Concurrent submissions produced one logical record.
- Personal Commands browser focus/type/click created a Unicode task on the final
  deployment, updated an existing task, and reloaded. The page showed four saved
  tasks. Independent Supabase queries confirmed exact titles, IDs, operation
  keys and status; the limited role had zero outside-table privileges.
- The screenshot was inspected. It still includes the obsolete SecurityAgent
  overlay described in b2; it is not an unobstructed UI proof. Semantic browser
  actions and independent database readback provide the functional evidence.
  That protected dialog was not operated or bypassed. Its old credential item
  was already deleted. The owner can select **Deny** locally when available.
- Development-only `PC_G2_DEV_20261017_C1` was created, consumed through native
  `vercel env run`, removed, and confirmed absent in a fresh process. No `.env`
  credential file was created. This step did not start another deployment.
- Build logs confirmed seven uploaded files and successful output deployment.
  Vercel's npm runner emitted an `Unknown env config "cache-dir"` warning; the
  build completed. Nineteen final runtime request records contained ten 200s,
  three 201s and the expected 400/405/409/413/422 responses. **Zero final 5xx**.
  The earlier malformed-body 503 remains recorded separately.

Native `vercel curl` generated a project automation access token for its
protected HTTP checks. The token was never shown to the model or placed in
creator arguments or credential files. The CLI internally passes its header to
curl; no claim of complete OS process-argument isolation is made. Cleanup found
that exact token by fingerprint/creator/time, revoked it through anonymous stdin,
confirmed absence, preserved other entries and kept SSO protection unchanged.
No further protected curl call was made after revocation.

## Verification and installed state

| Check | Final result |
| --- | --- |
| Agent unit/integration suite, including rollback regressions | 441 passed; zero failed/skipped |
| App and target-guard suite | 28 passed; zero failed/skipped |
| JavaScript/dependency check | 199 modules; exact dependency pins |
| Native helper and Control app | Swift builds/signing passed; Control strict signature check passed |
| Native emergency-stop transactions | 17 isolated checks passed; live Stop not clicked |
| Installed release preflight | Integrity, isolated runtime, file/process and default restriction checks passed |
| Installed Control UI | PID 93255: Full Control enabled, Running, Resume disabled |
| Connected agent | Healthy; Full Control/owner trust active; no stop or abnormal hold |

Validated repository source: `b46a1d7eb57dec82e46498b568c5f81f4915462f`.
The final documentary commit is the branch tip containing this report; its SHA
is reported after push. Installed executable source remains
`c1a4d5edd71a4cdb3ee75da3b94e1d225d674673`, digest
`719ec8b7b6acc07faa5aebeb295864e8e48fa207599d1ade0bc93a5262e14cac`.
Runtime, native and installation source have no differences from that release;
this change is confined to the benchmark and evidence. No service reinstall was
needed. Full Control preference hash and unrelated untracked Mail evidence are
unchanged.

Live commands, tests, native builds, provider CLI, browser and Git operations
used the installed Personal Commands MCP. Independent provider observations
also used Vercel/Supabase connectors. Source editing and independent local
inspection used the coding tools. This is not an assertion that every tool or
every test assertion was a distinct phone workflow.

## Cleanup and limits

All owned QA Previews are absent from the project list; an independent Vercel
lookup returned 404 for the final ID. The exact four synthetic rows, table,
schema and role were removed in a guarded transaction **without CASCADE**.
Independent Supabase readback found zero QA schemas/roles and 541 migrations.
All three QA configuration names are absent. The original production deployment
`dpl_3HyM9AWGDxtENLLQEqaVzsoWKUzo`, framework, Node version and protection are
unchanged. No business data, paid resource, main merge or production deploy was
part of this work. QA sessions exited and the two original Chrome tabs remain.
Private source/failure evidence is intentionally retained.

G2 remains open for actual phone/cellular and reboot/login acceptance, the
remaining provider/transport failure cases, and unqualified FS-6/FS-8 scope.
The real human Stop/Resume cycle remains owner-deferred. G5's daily-use soak is
also open. The existing harmless-heredoc catastrophic-keyword false positive
still has the reviewed-script workaround; its restriction was not weakened.
No new evidence identifies the historical writer of the unexpected stop marker.

The pending physical-check question requires the owner at the Mac to log in
after reboot and a phone with Wi-Fi off. Neither elapsed time nor these automated
passes is approval to reboot or evidence of those device conditions.

## Owner steering after acceptance

The owner explicitly deferred G2 on October 17 and requested other tasks. The
remaining G2 checks are saved as open; no reboot, cellular test or further G2
qualification will run during the next roadmap work. FS-9 acceptance stands.
