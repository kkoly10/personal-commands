# ChatGPT response display investigation — October 17, 2026

## Latest follow-up — reset completed, failure remains open

The owner-approved **chatgpt.com site-data reset was completed** through
Chrome's site-information dialog. Chrome showed that site's saved-data entry
removed. Both old diagnostic ChatGPT tabs were closed before a fresh page was
opened. The original conversation again displayed **three response-failure
placeholders**, with no renderer sandbox iframe present at observation time.
The expanded console confirmed a new **QuotaExceededError** while Statsig
attempted to write its evaluations cache. The cache-key suffix differed from
before the reset. This does not establish why that fresh write exceeded quota.

The earlier single-cache-entry removal was also insufficient. Neither
intervention is credited as a permanent fix. A first-party rendering failure is
observed; its exact triggering condition and relationship to the storage
exception remain unproven. The independent no-tool control also failed again.
The legacy recovery observations below remain historical evidence, not current
passing acceptance.

### Source investigation and adversarial conclusions

- Statically inspected 134 already-observed public ChatGPT script assets,
  totaling 28,582,011 bytes. Downloaded code was never executed. The exact
  failure message is in module `N55` of
  `https://chatgpt.com/cdn/assets/956483.07130e2eed.js`, in the interactive
  response renderer. Several initialization, invalid/oversized payload and
  runtime failure paths share that fallback. Public DOM attributes did not
  expose the actual failing stage; no internal diagnostic flag was forced.
- [React's error reference](https://react.dev/errors/418) identifies 418 as a
  server/client hydration mismatch with multiple possible causes. It does not
  identify this incident's cause.
- [Statsig's SDK documentation](https://docs.statsig.com/client/javascript-sdk)
  describes local caching. [Web Storage quota guidance](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
  explains quota exceptions. Free disk space is not the same as an origin's
  Web Storage allowance. The warning was expanded in Chrome's console rather
  than inferred from its generic label.
- The source comment asserting that a nested JSON `content` key caused a
  ChatGPT bridge failure was unsupported and is corrected. The established
  output shape remains compatible. The [MCP specification](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)
  permits text result blocks; JSON embedded in their text remains data at the
  protocol boundary. Five new tests traverse the actual SDK transport and
  registered handlers, validating Unicode/HTML-like text, nested JSON, task
  receipts, image separation and redacted errors. All five passed. This tests
  the MCP contract, not every behavior of ChatGPT's private bridge.
- An expected marker inside a user prompt cannot prove that an assistant reply
  displayed. Failure placeholders take precedence; assistant output must be
  inspected separately. No old side effect was repeated to recover display.
- Unauthenticated retrieval of the standalone sandbox document returned 403;
  that is not evidence that the embedded authenticated page request failed.
  No access control was bypassed. A pending DevTools document row without a
  response body was not treated as proof of a server failure.
- The [OpenAI status page](https://status.openai.com/) showed aggregate systems
  operational. Its stated scope does not exclude an account/client-specific
  fault. [OpenAI troubleshooting](https://help.openai.com/en/articles/9047779-why-is-my-chatgpt-taking-so-long-to-respond)
  recommends browser isolation and collecting diagnostics when problems persist.

### Verification, cleanup and exact remaining step

The full source suite was run through installed Personal Commands process
execution: **513 passed**, zero failed/cancelled/skipped. The source check
passed for **207 modules** and pinned dependencies. One initial targeted
invocation referenced a nonexistent test filename; it was a harness mistake,
corrected before the successful wire and full-suite runs. Real authenticated
MCP `tools/list` returned **122 tools**, with all task/workflow/routine bindings
present. Installed health remained OK, Full mode, owner trust active and no stop
or abnormal hold, on `a42d97992fe1c6d5ed623e66c5fb97ccfdcfaa6a`.

Only comments, regression tests and documentation changed; executable runtime
behavior did not. No release restart or rollout was necessary. The earlier
native builds, immutable rollout, rollback and 17 isolated stop checks remain
recorded evidence; they are not represented as newly rerun in this follow-up.
G2 and physical human takeover acceptance remain pending under their existing
scope.

The owner additionally authorized memory/storage cleanup. Removed npm's
regenerable package-download cache, 108 Homebrew download-cache files
(398,623,270 logical bytes), and the 134 disposable public-source downloads.
The source URL/hash inventory and paraphrased findings remain. Installed
packages, project dependencies, Xcode data, rollback releases and existing QA
receipts were preserved. All owned browser tabs and DevTools were closed;
only the user's pre-existing New Tab remained. Available Data-volume space
increased by **1,141,884 KiB** (about 1.17 GB), to **39,728,328 KiB** (about
40.7 GB). Reported memory free changed from **42% to 51%** on this 8 GiB Mac;
background activity prevents attributing every byte of that change to cleanup.
Swap was 2,919.94 MiB before cleanup; no reboot or swap manipulation was used.
[npm's documentation](https://docs.npmjs.com/cli/v11/commands/npm-cache/)
explicitly supports cache cleaning to reclaim disk space.

**The remaining browser comparison requires owner input.** The browser tool's
security policy denied access to extension settings. No alternate mechanism
was used to inspect or change them. The owner was asked to manually open a
clean Chrome profile with no added extensions and sign in to ChatGPT, leaving
Codex open. That comparison is pending. The site reset approval has already
been used; it is not being requested again. Vendor-side diagnostics may be
needed if the clean-profile case also fails. No diagnostic packet has been sent
to OpenAI or another recipient.

- [Follow-up machine evidence](evidence/2026-10-17/chatgpt-rendering-holistic-followup.json).
- Private plan, screenshots, source inventory and logs:
  `~/Documents/PC-Holistic-QA-20261017`.
- Unrelated untracked Mail evidence remains unchanged and excluded from commits.

## Earlier recovery result

The same response-loading failure was reproduced in a fresh ChatGPT
conversation with **no selected plugin and no tool calls**. Personal Commands
execution is therefore not a necessary trigger. The Mac runtime stayed healthy
on `a42d97992fe1c6d5ed623e66c5fb97ccfdcfaa6a`, in Full mode, with owner trust
active and no emergency stop or abnormal hold.

A native Chrome **Command–Shift–R** reload restored the plain control's exact
response and subsequently the original acceptance conversation's missing
reports. No task, download, saved routine or other side effect was repeated.
This establishes a browser-level recovery. It does **not** establish a
permanent fix or prove which cached asset, extension, client state or service
condition caused the failure.

## Controlled comparisons

| Case | Result |
| --- | --- |
| Original actual ChatGPT task/routine conversation | Saved reports failed to display, including previously visible reports |
| Plain control without tools | Initial reply displayed, including immediately after ordinary reload |
| Plugin mentioned, explicitly no tools | Reply initially displayed; after reload both replies were unavailable. Timing and plugin addition were confounded, so plugin causation is not claimed |
| Independent fresh plain-only conversation | Same failure verified visually, without plugin selection or any tool call |
| Cache-bypassing native reload | Plain-only response and original reports restored after load completed |
| Installed MCP read-only envelope checks | Health, task status, routine list and file read all returned valid JSON text content, 83–917 bytes, with no errors or widget metadata |

Browser-console diagnostics captured minified React error **418** and Statsig
cache-write warnings. They also occurred on ChatGPT's home/control page, so
their presence does not prove the specific response failure's cause. The
available cache warning exposed no detailed exception. No hidden browser
storage, credentials or internal application state was inspected.

An ordinary reload was insufficient in observed cases. After the native hard
reload, one browser automation query timed out while the page was loading;
native Accessibility and a later screenshot showed the expected reply. That
timeout alone is not counted as proof of another renderer crash.

The original incident's 99.7% renderer CPU observation is retained in the prior
acceptance report. This follow-up observed 33% system-wide memory free. Neither
measurement independently identifies the underlying defect or proves that all
memory-related issues are impossible. Recent agent/tunnel stderr contained no
matching error, but absence of stderr is not proof of perfect transport.

## What remains unknown

The exact internal ChatGPT/client defect is unproven. Cached client assets or
state, a ChatGPT response-loading problem and extension interaction remain
possible contributors. A clean extension-free authenticated browser comparison
or OpenAI-side response diagnostics would be needed to separate those causes.
No extension was disabled, no website data or login was cleared, and no
speculative agent patch was installed or credited as a fix.

OpenAI's [plugin troubleshooting guidance](https://developers.openai.com/plugins/deploy/troubleshooting)
calls for separating server, component and client failures and collecting
diagnostics before escalation. The server's text-only result envelope is
consistent with the optional fields in the [tool result reference](https://developers.openai.com/plugins/reference).
These sources do not diagnose this specific account's error.

The sanitized evidence is prepared for review; it has **not** been sent to
OpenAI or another recipient. A failed display should be recovered by reloading
or requesting existing status, not by blindly repeating an external effect.

## Exact remaining physical acceptance

When the owner is at the Mac:

1. Open **Personal Commands Control → Personal routines… (no AI required)**.
2. Select **Enter Private Human**. AI tool requests should now be refused.
3. Use **Download HTTPS file…** for one harmless file and verify completion.
   This is the native human route; it should remain usable while AI is blocked.
4. Select **Allow AI tools again**.
5. Confirm AI health/tool access returns. Record the observed results.

This is a one-time acceptance test of local takeover and handback. The native
dialogs' usability is part of that observation. It requires no reboot, no G2
resumption and no live emergency-stop activation. If macOS presents its own
Keychain dialog, the owner completes that local interaction. The automated
role/privacy tests already passed; they do not replace this human observation.

The newer saved-routine dialogs also retain their separate physical usability
acceptance. This follow-up did not activate Private Human or simulate the
owner's actions through another execution path.

## Evidence and preservation

- [Sanitized investigation evidence](evidence/2026-10-17/chatgpt-response-rendering-investigation.json).
- Private screenshots and envelope checks:
  `~/Documents/PC-Response-Diagnostics-20261017`.
- The 508-test installed release is unchanged; the suite was not rerun for this
  documentary diagnostic update. Roadmap/link integrity was checked separately.
- G2 stays owner-deferred. Existing runtime receipts and unrelated untracked
  Mail evidence are preserved. No production/business data was changed.
