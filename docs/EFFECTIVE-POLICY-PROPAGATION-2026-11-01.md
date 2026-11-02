# Shared execution-policy consistency — November 1, 2026

## What this patch changes

Six shared execution modules now use the policy already resolved by AgentRuntime instead of checking a stale startup configuration a second time: filesystem operations, filesystem search, direct processes, shell execution, terminal execution, and Git operations. This removes an inconsistent rejection when a private runtime context authorizes the requested scope. It also fixes the inverse defect: an old startup grant must not override a narrower runtime-selected scope.

The policy context is supplied internally by the runtime, not by tool arguments. Public callers cannot invent an effectiveConfig grant. The patch does not widen configured filesystem roots, create owner consent, enable unsigned installers or insecure downloads, suppress explicit owner restrictions, remove administrator enrollment, or change browser verification. It is not a claim that all authorization barriers are removed.

The existing broader draft in PC-Full-Control-Authorization-20261029 is preserved. PR #49's updater branch and the live cloud relay are untouched. These are shared modules rather than Mac-specific command exceptions; native Windows qualification and installation of this patch remain separate.

## Adversarial verification

The new isolated regression suite initially produced 2 passes and 8 failures against the unchanged base. It reproduced rejected valid operations and one failure to respect a narrower effective scope. After the six-file correction, the focused selection passed 34/34, including real temporary-file effects, a real Node child process, a real Git repository, shell working-directory readback, private-context isolation and existing owner-control tests. The Mac visible-Terminal selection uses a synthetic app runner; it is not a claim of a new live GUI acceptance.

The first full run reached 1,293 passes, 1 failure and 219 skips. The single failure was an absent zod dependency in this new worktree's cloud test package, not an assertion failure. Existing dependencies were copied only after lockfile equality was verified; the failed two-test selection then passed unchanged. The complete final run is captured in docs/evidence/2026-11-01/effective-policy/mac-full-regression.txt. Do not count platform or optional-runtime skips as passes.

Final full-suite result: **1,514 tests; 1,295 passed; 0 failed; 219 platform/optional-runtime skips; 0 cancelled.**

Static validation passed for 516 JavaScript modules with exactly pinned dependencies. Git whitespace and roadmap integrity checks passed. All 26 native source files match the already qualified source worktree, and the existing native, local-control and OCR build records verify. No native permissions were changed.

## Release boundary

At inspection, the live Mac still ran d1cbc14a6e406b89dd1461590e91ba0f7a910ee5. A managed payroll preview and another managed interactive shell remained running, and another payroll agent was issuing commands. Do not stop those unrelated sessions merely to claim installation. The existing Mac rollout script restarts the agent; this patch adds no alternate updater or hot-reload mechanism.

Release staging and preflight: not yet attempted at this checkpoint.

Activation is not scheduled by this document. No Mac runtime activation, Windows runtime update or cloud deployment is implied by committing or staging these files. The original browser human-verification pause is outside this patch and remains unresolved.

## Evidence

The checkpoint record preserves original failures and focused results with request identifiers: docs/evidence/2026-11-01/effective-policy/checkpoints.json. The complete final test output is retained beside it. Source verification, staged integrity, installed provenance and live task acceptance are distinct claims.
