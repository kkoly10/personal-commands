# Private Windows runtime composition: signed administrator client

This private checkpoint starts from `4378634978d021aa387295e06b4d93807640e7eb`, preserving the installed Mesh work. Its separate worktree is `C:\Users\Komlan\Documents\PC-SignedAdmin-Client-20261028`; the original Mesh worktree, branch and remote were left unchanged.

Only two production files change:

- `agent/src/runtime.mjs` adds a signed-admin call bound to the authenticated client's internal principal token. It retains generation, revocation and ordinary runtime policy checks.
- `agent/src/devices/windows-cloud-runtime.mjs` uses that closure instead of mistaking the original transport proof for the runtime's different opaque token.

The new principal regression uses the real Windows cloud adapter and AgentRuntime with a synthetic provider. It does not execute an administrator command. Two existing native fixtures are also corrected: the Control window fixture includes its real `maintenance-setup.ps1` dependency; the identity fixture groups PowerShell concatenations and asserts six intended invalid names. The original expression produced eight values, including two valid owner names. The identity guard correctly rejected all six intended invalid values without a product-source change.

## Source and test binding

The private runtime snapshot omits the repository's docs and cloud directories. A literal roadmap invocation there failed with the genuine missing `docs/ROADMAP-STATUS.json` prerequisite. No partial check was represented as a pass.

Qualification used genuine required repository context from public commit `abd6d4d3b1593fc219932fbbc3697e43739f4ede`, plus every tracked agent file from this private candidate, including its staged regression. Historical installer distributions and unrelated media were excluded from the context package; no substitute files were fabricated.

- Required-context ZIP: 4,753,049 bytes; SHA-256 `1f9bcc9e3b9c1245b270f88de68ac40ecac5fc193ebf30f5f3e4c48b192761ef`.
- Candidate agent inventory: 624 files, verified in both worktree and QA directory before and after tests; manifest SHA-256 `10ca7501aeccfb24ae07ec8a26febf172a7494f9e6402898423c5fae8301e0aa`.
- Pinned installed Node: v24.22.1; SHA-256 `d702daa815eabbff763c7d3808e235cf031cf2ca70211b56847bc72f51e240e5`.
- Locked dependencies were unchanged. Tests used copies of the installed native components; all three executables and their feature manifest remained byte-identical.

## Actual Windows results

- Signed-admin principal regression: 7 passed, zero skips.
- Corrected native fixtures plus principal regression: 18 passed, zero skips.
- Complete unmodified 211-file agent runner: 1,301 tests; 1,138 passed, 163 explicit skips, zero failures or cancellations.
- Final full log: 153,479 bytes; SHA-256 `eeeaac6220b6a1ec84825bd420cb6b5a4c03263dfb68581aa5bdbbfa5acd1406`.
- Literal roadmap check in the composed context passed after the full run: 61 workstreams, 144 links and 163 MCP tools. This checks documentary integrity, not installed capability.

The initial complete run is retained separately: 1,298 tests, 1,131 passed, four failures, 163 skips. Two failures came from the first QA composition omitting genuine acceptance/benchmark fixtures, and two exposed the fixture defects described above. Its raw log SHA-256 is `2deeceebe482c0bd113654252271f19aec33599383e2b16c79f7ba084ec2aba7`. Independent source review passed for the authority fix and both fixture corrections.

## Deployment status at this source checkpoint

These tests do not activate a release or establish successful signed broker execution. Deployment uses the existing first-party `launch-windows-runtime-update.ps1` with `-NativeComponent preserve`, followed by fresh installed provenance, unchanged broker/native checks and a separate signed read-only acceptance command. No signing key, protected broker, Windows security setting or production native component is changed by this checkpoint.
