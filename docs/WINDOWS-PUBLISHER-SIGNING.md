# Windows publisher signing for Personal Commands

The existing PC runs the installed native executors but blocks the new utility/fixture binaries with Application Control error 4551. Code Integrity events 3033/3077 identify a signing-policy rejection. This is an existing operating-system requirement, not a new Personal Commands approval flow. The owner has no existing signing certificate or Azure Artifact Signing account. No subscription was created and no fee was incurred.

## Prepared release path

1. Obtain a publisher signing identity trusted by this PC. [Azure Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/overview) requires an Azure account and publisher identity validation; an account cannot be represented by a synthetic local certificate. A suitable installed public-trust Windows code-signing certificate with private key is an alternative.
2. Build the three native executables using `agent/scripts/build-windows-native.ps1`. For an installed certificate, run `agent/scripts/sign-windows-native.ps1 -CertificateThumbprint <actual certificate thumbprint>`. The script requires a private key and code-signing EKU, timestamps the signatures and verifies their status. It does not create a trusted publisher or use Azure credentials automatically.
3. Run `node agent/scripts/preflight-windows-native.mjs --record-manifest`. Desktop feature contracts and an actual owned process launch must succeed. No feature manifest is recorded after a failed launch check.
4. Build the immutable Windows release with `cloud/connection/scripts/build-windows-package.ps1`. Set `PC_SIGNING_CERT_THUMBPRINT` for the installed-certificate signing path. The package preserves the signed binary bytes; setup preflights before replacing the scheduled task. Azure remote signing integration remains to be configured once a real account/profile exists.
5. On this physical PC, qualify ZIP malicious-member/round-trip fixtures, Core Audio mute preservation, visible terminal outcomes, exact menu/recovery targets, synthetic credential filling, privacy/stop and installed restart. Hosted CI is not evidence of this PC's App Control acceptance or foreground UI behavior.
6. Publish a new stable package only after those checks. Preserve the preceding package and scheduled-task definition for rollback.

The immediate runtime overlay uses the existing accepted executables without recompiling, replacing or loading blocked native code through another host. Its catalog omits unqualified native features. Publisher signing, actual communication-provider setup and the full native parity qualification remain open.
