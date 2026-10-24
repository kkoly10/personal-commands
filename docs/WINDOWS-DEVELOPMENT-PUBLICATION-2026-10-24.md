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
