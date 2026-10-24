# Windows development download publication

Owner authorization: “Publish it.” Continuation of SCOPE-040. This publishes the existing unsigned development installer; it does not certify Windows 10, sign it, change Windows security settings or replace an installed agent.

## Preserved source and actual artifact

Web base: main `0c6186626e47fdae5b2061161a5ba811549d6b4d`. The separate installer branch `feat/windows-companion-installer-20261023` is preserved and pushed at `957234899cc56385b976f3c47dca248b1d53050f`. Its real Windows-built payload source is `d2c4966916ef4f823c66f70ef1d63a01f8deaa98`. No older browser/auth/runtime history is merged over current main.

- File: `PersonalCommands-Setup-d2c4966916ef-x64.exe`, 24,489,029 bytes.
- SHA-256: `0dd81b5fe3b24ba266ef830958b542d11fe67dca5389886c753b9098731ba69c`.
- Payload: 1,588 inventoried files; digest `521609dfe4ea8eea04385f803b590dd9e81a2bc0aa34f9cff34d99dc28bc1412`; bundled Node 24.15.0 x64.
- Fresh Windows `verifyCompanion` revalidated the actual complete payload, source and tree digest, executable hash/size and absence of local `.env`, connection files, encrypted device state and agent-state folders. It did not launch or install the blocked unsigned executable.
- GitHub prerelease: https://github.com/kkoly10/personal-commands/releases/tag/windows-dev-d2c4966916ef. The independently returned asset digest and a separate Mac download match the original hash. The private repository requires GitHub sign-in for its release page; the first-party static website will supply the public download.

## Design challenge and corrections

Publication must not silently update existing computers or promote a signed-commercial claim. The legacy bootstrap/stable manifest remains unchanged. The new development manifest selects an immutable same-origin executable with an exact source-bound filename, size, hash and explicit unsigned/unqualified status. An external URL, traversal, wrong architecture/version/type, omitted required field or falsely signed declaration fails the client selection.

The public download page explains the actual two-file process. The account Add computer flow supplies a private one-use `connection.pcdevice`; it is not bundled into the executable. Existing fragment handling erases it from the address and exports only the declared fields, without consuming/enrolling it or fetching private state. Expired, wrong-origin, wrong-protocol and malformed invitations do not export a file. Expiration is checked again after the asynchronous manifest request. No new permission system, framework, daemon, account flow or updater is introduced.

Source tests pin the independently frozen original Windows artifact digest, rather than accepting a self-consistent changed manifest/file. Both actual MZ/PE bytes and size are checked. The public page's link/hash must match the manifest. The first focused run had five passes and one VM fixture failure: cross-realm object prototypes caused strict equality to reject identical request data. A structural JSON transfer fixes that assertion without changing any expected values or production code. Original red and corrected green logs are retained.

## Newly executed verification

- Focused publication/invitation regressions: six passed, zero failed.
- Complete Mac cloud suite: 214 total, 205 passed, zero failed, nine explicit skips.
- Windows full web checks, staged static file/header/digest checks, actual first-party download and final publication follow as separate evidence. Historical native installer/signing checks are documented on the retained installer branch, not represented as newly run here.

## Open boundaries

Authenticode is NotSigned. Physical Windows 10, normal graphical installation/uninstall/reboot and clean-machine qualification remain open. The known Windows 11 App Control refusal is preserved; no alternate executor, policy change or new launch was used to force that installer to run. Both existing agents, owner controls, authenticated hub, iCloud account binding, cloud owner browser and mobile v6 work remain unchanged. Optional Office/Python backends are not bundled or newly qualified by this publication.

## Actual delivery and concurrent repair reconciliation

The original publication source `1c6e4c347745c9f6a731c983ab44f5f64a49fe53` passed **183 of 195 Windows web checks**, zero failures and 12 explicit skips. A fresh GitHub clone and both retained dependency lockfiles were used. The initial combined clone/dependencies/test shell exceeded its 30-second process budget and received SIGTERM; its partial log is retained. The complete suite then ran as its own managed Node process and exited normally. This is an orchestration-budget interruption, not evidence of a native crash or repaired installation failure.

The staged executable passed complete HTTP byte/hash/header checks. Actual Chrome downloaded it to the Mac's Downloads folder and a separate hash matched the frozen build. The Windows machine independently fetched the staged executable and hashed a new on-disk readback; it did not execute or install it. The permanent `/download/windows/`, development manifest, setup page and executable were read back successfully after promotion. The older stable bootstrap remains `a96136eca875` and is not silently advanced.

The production baseline had independently moved to browser source `3df7b7199a9216fddf73f14da8f34c536a76311d`. The baseline assertion detected this, but the manual shell sequence continued its following promotion command: an operator sequencing defect, not a successful guard. The actual production history is preserved. Before final publication, that newer saved-profile/closed-session/per-executor repair is merged into this branch, preserving its original source, tests and report, as well as current account authentication. Subsequent release readbacks and promotions are separate dependent steps.

Reconciliation adds the fifth existing-hub broker method for saved-profile reads, validates exact target/readback and closed lifecycle outcomes, and retains account barriers ahead of the new route. Original focused merge failures are retained: function-cache placement, a VM helper missing the newer error decoder, and a harmless changed error sentence were corrected. A fresh adversarial probe additionally reproduced saved-profile names remaining visible after account change even when their cached map was cleared. The correction clears the selector and hides it as well; original red and corrected final suite evidence are retained. Late old-account profile replies and anonymous/stale-account HTTP profile requests are independently challenged. The fresh final combined Mac suite passes **229 of 238**, zero failures and nine explicit skips. Combined Windows/hosted source qualification follows separately.

Public development download: https://personal-commands-connection.vercel.app/download/windows/ . This is publication and artifact delivery acceptance; all native installation gates above remain open.
