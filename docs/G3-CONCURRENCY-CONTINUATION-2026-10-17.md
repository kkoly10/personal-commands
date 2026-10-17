# G3 concurrency continuation — October 17

## Scope and acceptance

The owner deferred G2 and requested the other roadmap work. Completed FS-9
acceptance is saved at `49e58505458c99d1cc72dc16c1c1efbbeb758438` on the existing
development branch. G2 checks, reboot and cellular validation remain deferred.

The next slice is MULTI-03 shared Git metadata coordination. Separate worktrees
have distinct working directories but share refs/objects/administrative state.
The current arbiter keys Git locks only by the nearest worktree root. Reproduce
that gap with disposable actual Git worktrees, then coordinate their common
metadata while allowing independent repositories and unrelated file work.

Acceptance requires a failing-before/passing-after regression, adversarial path
and malformed-metadata checks, full source suite, native/release preflight and
installed verification through Personal Commands where applicable. Preserve
current Full Control, live stop state and unrelated untracked evidence. No cloud
deployment, production data mutation, new authentication scheme or main merge.

This does not establish actual separate ChatGPT/Claude transport identities,
complete task snapshots or durable unattended workflow acceptance. Those remain
separate G3 criteria. Other recent project chats were reviewed; their guidance
and commercialization research are not duplicated as new runtime work.

Implementation and installed results will be appended after verification.

## Reproduction and adversarial repair checkpoint

Four of five disposable real-worktree regressions failed before the repair. The
first test-harness revision also exposed a /var versus /private/var alias in its
own relative-path setup; it was corrected before recording the product baseline.
The corrected baseline was one pass and four failures. Shared metadata now has
a canonical subtree lock alongside the individual worktree lock. Unrelated repos
and ordinary separate-worktree file writes remain concurrent. Metadata reads are
bounded and reject non-regular files without hanging.

An adversarial pass then reproduced two stale-target cases: a queued Git call
and a later step of a multi-step task could run after its repository pointer was
changed. Both now revalidate their resource snapshot before action. Remaining
task steps stop with ACTION_RESOURCE_CHANGED; earlier effects are not silently
repeated or rolled back. Nine added regressions and the full 450-test agent
suite pass on macOS with no failures or skips.

The first connector-level concurrency attempt was serialized upstream and was
inconclusive. Two authenticated loopback MCP requests then reproduced actual
installed overlap on c1a4d5e: the linked-worktree add completed during the primary
worktree commit hook. They exercised the installed server using the existing
local authentication, with the credential only in runner memory. This is not
separate ChatGPT/Claude identity acceptance. The bounded hook and all commits
belong to a disposable local repository without a remote.

Another adversarial pass found an alias pointing directly into a nested
worktree folder could miss the physical repository ancestor. Its added test
failed before the correction. Root discovery now resolves the case-preserving
physical working directory first. Ten added regressions cover the complete slice.

The first clean-checkout test run preceded native builds and correctly failed
three native prerequisites, with one skip. Build ordering was corrected; the
next clean run passed all 450 then-existing tests. That staged candidate was
not installed because the later nested-alias regression was still being fixed.
The final candidate must pass all 451 tests before installation.

Candidate installation and installed after-repair comparison remain pending.
