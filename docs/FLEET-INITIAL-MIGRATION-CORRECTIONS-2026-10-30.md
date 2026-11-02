# Initial fleet migration corrections

These corrections extend the reviewed browser shutdown source
`ae2f2269b26561d33ad330d1e56323ce00cbccf0`. They address two problems found while
preparing the remaining owner computers for their first shared-updater adoption.
They do not declare installation or completion of the four-device rollout.

The owner released both previous testing holds on October 30: DESKTOP-MROET3A
has completed its Windows 11 upgrade, and the Mac is available. Native readback
confirms Windows 11 on that former Windows 10 computer. Earlier held-device
checkpoints remain historical evidence.

## Clock inference rejected during review

An earlier uncommitted candidate compared record/file calendar dates with native
boot dates. Its read-only Windows classification returned all 73 expected rows
without changing history, but that is not safe activation evidence. Independent
review reproduced a same-boot false positive after a simulated clock correction.
Apple adjusts calendar boot time when calendar time changes, and Microsoft warns
against using adjustable system time as elapsed-time evidence. See the primary
[Apple implementation](https://github.com/apple-oss-distributions/xnu/blob/main/osfmk/kern/clock.c)
and [Microsoft contract](https://learn.microsoft.com/en-us/windows/win32/sysinfo/system-time).
Neither actual device clock was changed. The original reds/greens remain evidence
of the rejected candidate; no installed agent used that new classification.

## Windows historical execution lifetime

The upgraded desktop retains three UNKNOWN, six failed and five cancelled
protected maintenance outcomes and two unclaimed queues. The previous observer
and native updater could leave those records permanently busy. Calendar dates
cannot establish their execution lifetime. Preserving an uncertain effect and
establishing a current safe administrator boundary are separate decisions.

The replacement candidate uses a public read-only lifetime verifier and a separate
fixed administrator writer. The writer must hold real effect and broker mutexes,
establish a stopped-broker boundary, positively inspect the native kernel actors,
and preserve the complete original request/result inventory. An acyclic protected
batch body, per-job references and final COMMITTED seal bind exact record bytes,
device/owner/key identity and the qualified writer/prover. Missing, partial,
changed or unreadable proof remains blocked. Callers cannot supply a cold-state,
boot-time or no-actors assertion in place of native verification.

The two unclaimed queues need explicit protected no-replay fences without a fake
request, claim or result. A narrow typed-fence-aware broker correction distinguishes
that verified never-claimed history from a missing-request orphan. Invalid fences
and every real UNKNOWN driver outcome retain conservative handling. Old-broker
rollback metadata is preserved and narrowly recognized; it is not deleted or
interpreted as proof that a command actually ran.

Only the committed physical-boundary proof can report `executionEnded:true`.
UNKNOWN, failed and cancelled outcomes keep their original states and bytes;
`completed` remains false. No command, lease, cancellation, driver operation,
output capture or historical request is replayed. The protected eleven-file
executor payload, real driver uncertainty guard, effect/broker mutexes and native
transaction rollback remain separate. The broker change is an explicit native
upgrade on both Windows computers, with supported transaction and independent
readback; it cannot be silently hidden in an ordinary agent package.

## Frozen task checkpoints

The Mac's four legacy uncertain `process.exec` checkpoints have no durable process
identity. They therefore receive no inferred process-exit or prior-boot claim.
Their exact `uncertainOutcome:true` checkpoint unconditionally prevents task
resumption before any command dispatch. They are retained business uncertainty.

The new journal classification recognizes that frozen checkpoint only with a
fully sampled durable receipt map matching current memory, no reserved
invocation, valid exact task shape and immutable owned file snapshots.
Every current process, task, queue, lease, invocation and browser blocker remains
independent. Final snapshot rechecks and the existing atomic admission fence still
apply. Retiring a runtime neither signals nor adopts an older detached process;
its release directories and configuration remain present. A completed handler's
historical pending snapshot remains business uncertainty; it is neither an exit
proof nor a newly acquired process lease. Existing terminal-app uncertainty and
all current resource guards retain their separate treatment.

An actual child-process regression keeps a real background command running and
observes update deferral despite the frozen journal. After the command's observed
completion, worker replacement preserves the checkpoint bytes. Ordinary task
execution and explicit resume both execute zero commands. An explicit refused
resume legitimately refreshes its existing metadata timestamp; the test separates
that later request from the byte-exact update preservation observation.
The same regression runs an independently owned external process through the
replacement, verifies continued progress without adoption or signaling, preserves
its historical pending receipt, and finishes that fixture through its own gate.

Modern timeout, signal and pending-result failure metadata receives the same
frozen classification only after its strict existing evidence schema, tool,
interrupted step, observation timestamp and recovery-session binding validate.
A real timeout regression observes the managed child's exit, replaces the
worker, and confirms ordinary execution and explicit resume dispatch no command.
The original failure and unknown outcome remain intact. A later explicit resume
may legitimately update its reason and timestamp; those later changes are
separate from byte-exact preservation during replacement.

## Mac retained OCR helper

The installed Mac's three native helper binaries have different identities from
the earlier public build reference. Their Swift source matches, but that does
not authorize replacing a permission-bearing executable. A compatible package
must use the nine exact installed native program/build files, preserve the old
native root, and keep their existing signatures and macOS permissions.

Source inspection confirmed retained-root routing for accessibility and system
dialogs. A two-process regression then reproduced a document-worker gap: the
parent selected the retained pins, but the newly started codec process had no
configured module state and stripped the inherited pins before launching Python.

The parent now constructs a separate fixed codec argument from its configured
pins. The codec validates the exact nine-member configuration and initializes it
once before reading a document command or launching a backend. Malformed present
configuration refuses; nonfleet operation remains supported with null pins.
Arbitrary inherited pin, Python and loader environment variables remain stripped.
Document input and renderer options do not choose the native configuration.

The focused acceptance includes actual parent Node, codec Node and isolated
independent Python processes, spoofed environment negative controls, malformed
configuration, default nonfleet behavior and the real codec entry's early refusal.
Synthetic pins are used for these transport checks; they do not execute a copied
Mac helper or claim installed permission acceptance.

## November 2 continuation

Fresh inspection found separate work installed on the Mac after the October 30
checkpoint. Source `2fdeeb454bf7c3ba9bab8905ce40e289e8ed7fc7` corrected propagation
of the runtime's privately resolved policy into six execution handlers. The
seven production/test files are byte-identical to the independently published
`f56d7647345cfd60fbb690f9a26938627d87af77` port. That exact correction is now
included in this working tree. Public arguments still cannot create the private
policy context, and narrower roots and protected paths remain enforced.

The combined policy, retained-OCR and frozen-task candidate passed 25 tests with
two explicit platform/interpreter skips on Windows, 27/27 on the actual Mac, and
26 tests with one Mac-only skip on Linux. The Mac and Linux checks used official
Node 24.22.2, the same 241 selected source/protocol files with before/after
hashes, locked dependencies and real independent Python interpreters. An initial
isolated Mac copy omitted protocol files and failed module resolution; the raw
red was preserved, the four exact public protocol files were added, and the
corrected run passed. Installed agents, services and owner browsers were not
changed by those tests. These are candidate checks, not final release evidence.

The Mac later reported source `880a69a4b70f8b1389d331191210e752063ca418`.
Its additional browser-discovery/native source changes were exported from the
actual public source worktree and integrated for review. Review reproduced a
stale-PID retirement gap: a dead saved PID alone does not prove absence of a
browser using the same profile. The existing October 30 workspace incident is
a real counterexample. That path requires correction and qualification before
any shared publication. The earlier 241-file test snapshot does not qualify
these later browser changes. The newer installed Mac native identity also needs
a fresh bounded installer preflight; the old nine-file composition cannot be
silently reused.

Windows review corrected two further issues. Exact payload arguments retain
their original slashes; a separate normalized view is used only for Windows
path references. Historical immutable lifetime graphs remain valid across a
later supported native patch, while current enrollment, administrator key,
protocol and protected-file integrity are checked independently. The corrected
six-suite checkpoint passed 54/54 on actual Windows PowerShell 5.1. Later source
recognition changes require their own final qualification.

The exact retained `ae5112ea...` ProcessHost was read through the supported,
hash-bound public-program reader and inspected strictly as data. A fresh offline
compilation of its reviewed source differed only in COFF timestamp and module
ID; every other byte matched. It uses atomic JOB_LIST assignment, suspended
creation, no breakaway flags and kill-on-close. No old helper was executed.
The fourteen actual protected requests were then projected read-only, preserving
their original bytes and exporting only fixed plan/type/source-hash metadata.
Five older fixed diagnostic requests instead name `e7b9a642...` with helper
`85fe5b44...`; those require their own narrow containment/source recognition.
Neither normal job containment nor this migration establishes the lifetime of
external effects delegated through services, WMI or scheduled tasks.

The later Windows recovery candidate passed 78 source-bound tests using actual
PowerShell 5.1 and disposable files. It prepares permanent negative replay
barriers before stopping the broker, records a truthful physical exit witness,
resumes only the same finite consumed installation transaction, and publishes
body/references/seal with create-only atomic operations. Exact prior source pairs
remain supported. These checks inject High identity and Task Scheduler backends;
native administrator ACL, Scheduler recovery and the real production cold
boundary remain separate acceptance requirements.

The held-source security review completed with three low-severity browser
control findings established by source tracing and one deferred download-lifetime
hypothesis. The platform filter stopped the proposed dynamic validation workers
before execution; no native reproduction or rerouted blocked test is claimed.
The next candidate adds fresh owner authorization to stale retirement and a
shared, bounded store for unresolved verification records. Both native browser
producers preserve other records, and a clear observation can resolve only its
exact stable document identity and the guard revision observed before inspection.
Positional Accessibility metadata, Safari observations without stable tab IDs,
and unbound legacy URL/title metadata cannot clear a live record. Ambiguous state
remains paused for local resolution. Ordinary browsing without a live guard and
unrelated exact native documents remain supported. The focused candidate passed
49 regression tests; this does not establish native fleet installation.

The complete Windows baseline ran 1,881 tests: 1,712 passed, 164 skipped and five
failed. Installing the missing locked cloud dependency resolved one failure;
its two focused checks passed. Replacing a 40-millisecond heartbeat assumption
with bounded progress polling resolved another; all five lifetime-history tests
passed. Three foreground checks still need the Windows Security dialog handled
by the owner. A full green native acceptance result is not claimed.

Fresh read-only Mac preflight verified all nine current native files, three
strict signatures and three coherent build records at the installed 880a69a
root. A separate public-QA C observer compiled with the explicitly selected CLT
SDK, passed 61 parser assertions, and matched only the harmless owned fixture PID
for both complete argument forms. Empty/spaced/quoted arguments were retained,
an environment entry that resembled a profile argument was excluded, and both
fixtures completed naturally. Before and after those fixtures, two-sample native
censuses observed no process references to the four exact profiles and no opaque
Chromium blocker. These checks changed no installed helper, permission or browser.

## Delivery evidence

On November 2 a fresh authenticated fleet-status read returned HTTP 404.
Vercel alias inspection showed production deployment
`dpl_AVjYrnTymJ3enX2Ag1fQnri7ukUX` at merged main source `acd9fe4` (PR85).
That branch did not contain the unmerged shared release service or its immutable
fleet assets. The integration now preserves both latest main and the staged
fleet branch before cloud restoration. Deployment and restored API/artifact
readback remain separate from the source merge and native agent acceptance.

The preceding sequence-5 release is independently observed active on the other
Windows 11 computer and the Linux browser worker. Windows deferred while an inert
owned command ran, then changed both runtime and supervisor after that command's
original timeout. Linux passed the main-only service signal and restart check.
Those observations qualify those two devices and the specified tests only.

The new correction still needs a frozen source, source-bound platform artifacts,
signed higher release, actual initial adoption on the remaining computers and
independent fleet acceptance. The Mac workspace browser was previously closed
through its supported native lifecycle. The latest agent now reports all four
old sessions closed; the independent native census also observes their profile
processes absent. No recovery, browser launch or closure was repeated for this
readback. Original operation and uncertain task bytes remain required
preservation inputs for adoption. The old cleanup plan must not be replayed
against the newer installed Mac source.
Public download promotion and PR merge remain
separate delivery steps. Publisher signing and independent clean-machine
qualification are not established by these owner-device checks.
