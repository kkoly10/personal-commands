# Windows installer signing continuation

## Why the graphical installer was blocked

The physical Windows computer's Code Integrity 3077 event names `VerifiedAndReputableDesktop`, GUID `{0283ac0f-fff1-49ae-ada1-8a933130cad6}`, status `0xc0e90002`, and the exact attempted candidate-02 installer. The installer has no Authenticode signature. The corresponding 3033 event and the original failed native test remain preserved. This is a verified Windows publisher-trust block; neither an OpenAI rejection nor missing recipient Node/npm explains it.

Both CurrentUser and LocalMachine personal certificate stores have zero code-signing identities. Read-only CiTool enumeration returned access denied; the event's policy name was available without elevation. No trust roots, App Control settings, owner controls or installed executors were changed. A signed build must still be tried through the original protected graphical route to establish actual acceptance.

## Implemented release path

The existing installer builder now accepts `--signing-config <absolute build-host JSON>`. It:

1. Verifies a clean, source-bound Windows service payload and copies it into exclusively owned build staging.
2. Signs first-party Windows native executables and PowerShell files; retains and verifies Node's vendor signature.
3. Requires actual Authenticode validity, the expected first-party publisher, code-signing EKU, a timestamp and SignTool `/pa /all /tw` verification. SignTool and the Azure dlib themselves require valid Microsoft signatures.
4. Runs the existing native contract/process preflight, regenerates inventories after signing, and verifies the resulting payload again.
5. Uses NSIS `!uninstfinalize` and `!finalize`, with exit zero required, for the embedded uninstaller and outer installer. Retains a signed uninstaller copy for independent signature readback.
6. Independently re-verifies final installer/uninstaller/payload bytes and binds the report to their hashes. A failed hook cannot produce a successful build report. Partial build evidence is retained.

The original payload is never modified. Build-host config, credentials and signing tools are not bundled. The signer uses an existing Azure CLI session or an installed certificate; it creates no identity, imports no certificate, and changes no Windows policy. Development mode remains explicitly unsigned. A successful signed build is a **publisher-signed candidate**, with production publication, installed uninstaller readback, clean-machine and Windows 10 qualifications still separate.

### Build-host configuration

Use the exact subject from the validated publisher certificate/profile, not a guessed subject. Example shape (replace all paths and resource names):

```json
{
  "schemaVersion": 1,
  "provider": "artifact-signing",
  "expectedSubject": "REPLACE WITH EXACT VALIDATED PUBLISHER SUBJECT",
  "signtoolPath": "C:\\pc-signing-tools\\sdk\\x64\\signtool.exe",
  "dlibPath": "C:\\pc-signing-tools\\client\\bin\\x64\\Azure.CodeSigning.Dlib.dll",
  "endpoint": "https://eus.codesigning.azure.net",
  "accountName": "REPLACE-WITH-ACTUAL-ACCOUNT",
  "certificateProfileName": "REPLACE-WITH-ACTUAL-PUBLIC-TRUST-PROFILE"
}
```

An existing certificate alternative uses `provider: "certificate-store"`, `certificateStore: "CurrentUser"` or `"LocalMachine"`, its actual `certificateThumbprint`, `timestampServer` and the same `signtoolPath`/`expectedSubject`. No private key, password, access token or client secret belongs in either config.

For a fresh native build, sign the three ignored build outputs **before** native launch preflight and companion packaging. Run this only in the isolated source checkout, never against the active installed executors:

```powershell
& .\agent\scripts\build-windows-native.ps1
foreach ($name in @('DesktopAgent.exe','ProcessHost.exe','UtilityAgent.exe')) {
  & .\agent\scripts\sign-windows-artifact.ps1 -FilePath ([IO.Path]::GetFullPath(".\agent\bin\windows\$name")) -ConfigFile C:\private-build-config\windows-signing.json
  if ($LASTEXITCODE -ne 0) { throw 'Native signing failed; do not package or install' }
}
node agent/scripts/preflight-windows-native.mjs --record-manifest
if ($LASTEXITCODE -ne 0) { throw 'Native launch qualification failed' }
# Build the verified Windows service companion with build-companion.mjs next.
```

```powershell
node cloud/connection/scripts/build-windows-installer.mjs --payload C:\owned\clean-payload --output C:\owned\new-signed-candidate --makensis C:\build-tools\nsis\makensis.exe --signing-config C:\private-build-config\windows-signing.json
```

The signing host needs Microsoft's compatible SignTool/dlib, .NET 8 and an authenticated Azure CLI with access to the validated Public Trust profile. Recipient computers do not need these build tools. Public Trust Test and private/self-signed certificates do not establish public distribution readiness.

## Adversarial corrections

The first new unit run retained five red cases: numeric account/profile coercion, a single-quote NSIS delimiter, a Windows-path positive control on Mac, and insufficient receipt metadata validation. These were fixed without relaxing hash/publisher checks. A separate actual Windows Unicode filename test then exposed PowerShell's default console encoding: the OS validated the signature but its filename receipt was mis-encoded. Explicit UTF-8 config input and console output fix that false rejection; BOM and Unicode positive controls are retained.

Additional review bound the final report hash to re-verified installer bytes, rejected credential-bearing timestamp URLs, suppressed raw provider output in favor of bounded diagnostic codes, and kept vendor identity distinct from first-party signing. These checks do not establish universal grader completeness or real cloud signing in the absence of an account/profile.

## Actual prerequisites and publication state

Microsoft's official [integration guide](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations), [setup guide](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart), [Public Trust model](https://learn.microsoft.com/en-us/azure/artifact-signing/concept-trust-models) and [pricing](https://azure.microsoft.com/en-us/products/artifact-signing) were checked. Basic is listed at $9.99/month for 5,000 signatures; publisher identity validation is required.

The owner approved that plan and the specified business/contact details, supplied the billing address and payment information directly, and explicitly accepted both the Microsoft Services Agreement notice and the separate Microsoft Customer Agreement/Supplemental Individual User Terms. Azure registration succeeded. The portal confirms an existing multifactor-authenticated sign-in; no new authentication method was enrolled by this work. Payment information is excluded from repository files and retained QA evidence.

The initial account was a Free Trial. The first Basic account creation was refused by Microsoft because Artifact Signing excludes free/trial subscriptions; the original refusal and empty resource inventory are retained. The subscription Overview lacked the documented upgrade button. The billing account's actual Add subscription form exposed **Upgrade Now**, which led to the supported upgrade flow. Upgrade succeeded with **Basic included support**. An independent ARM GET now returns `PayAsYouGo_2014-09-01`, spending limit `Off`, state `Enabled`. No duplicate subscription or paid support plan was created.

The approved `couranr-pc-57f700` signing account in `pc-publisher-signing`, East US, now reads back `Basic`, `provisioningState: Succeeded`, endpoint `https://eus.codesigning.azure.net/`. Creating this account begins the approved signing-service billing; an actual invoice/charge has not been inspected. The existing owner user was assigned the required Identity Verifier role **only on this new signing account**. No new application principal, credential or tenant-wide role was created. Certificate Profile Signer remains pending an actual validated certificate profile.

Microsoft's organization verification form is prepared but **not submitted**. It still requires the separate Artifact Signing Terms of Use acceptance and accurate company-domain email addresses, website, registered business address and business identifier. The owner was asked for these exact items and permission to disclose the previously supplied EIN if selected. No identifier was guessed or transmitted. No identity request, validated identity, certificate profile or first-party signature exists yet. The portal's separate terms pane repeatedly stalled; the direct organization form loaded and displays the actual agreement checkbox. Government-ID/verified-credential steps, if requested by Microsoft, remain owner actions. Provider processing is external; see the [identity validation requirements](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart#create-an-identity-validation-request).

Microsoft SDK BuildTools `10.0.28000.2705`, Artifact Signing Client `1.0.146`, portable .NET `8.0.32` and official Windows Azure CLI `2.91.0` were installed in isolated build storage. SignTool/dlib signatures validate as Microsoft Corporation, and actual .NET/CLI version checks succeeded. The Artifact Signing CLI extension `1.0.0` and registered resource provider are ready. No global PATH or runtime dependency was added to recipient machines.

A new clean detached Windows build worktree at source `8b9b1990c3ba1296c8598f9241b4b8d9f951bae7` compiled all three native components successfully. Their hashes and `NotSigned` state are retained; **none of these unsigned outputs was executed**. A first preparation command stopped on PowerShell's treatment of Git progress written to stderr. The original failure is retained; `FETCH_HEAD` and the absent target were reconciled before creating the worktree with explicit native exit-code checks. The source checkout remains clean, with ignored compiled outputs intentionally retained for signing. Signing, native launch preflight, packaging and original protected graphical acceptance still depend on the real validated publisher.

There is no fabricated signature or certificate, protection bypass, live installer rollout or public signed-download claim.

New source-bound evidence lives in `~/Documents/PC-Windows-Installer-Signing-20261023/evidence/`. All 70 original installer evidence files were independently rehashed unchanged. The original report's full agent suites are historical evidence; this continuation's fresh signing/compiler/cloud/installer checks are recorded separately in `docs/evidence/2026-10-23/windows-signing/validation.json`.
