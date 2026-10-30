# Publishing one shared fleet release

Use one approved source commit for all platform artifacts. A source push and a direct one-device installation do not publish a fleet release. The current lane is `owner-development` for the owner's computers and browser worker.

The publisher is `agent/scripts/publish-fleet-release.mjs`. It has separate `prepare` and `publish` actions. Preparation writes a new signed envelope only after local source, inventory, executable profile, archive and qualification bindings pass. Publication independently downloads each hosted artifact without credentials or redirects and checks the exact signed size and SHA-256 before assigning the release through the existing owner API. It does not enroll devices, choose Full Control, enroll an administrator, replace code roots or change OS permissions.

## Prepare the artifacts

1. Freeze and qualify the same full 40-character source commit on the applicable local Mac, Windows and Linux targets. Preserve source-bound evidence and explicit skips.
2. Build inventoried platform packages with bundled Node and locked dependencies, then apply `prepareExecutableReleasePackage`. Archive the prepared tree, including `EXECUTABLE.json`, without changing its inventory. Mac native identity pins must match the retained trusted native helper tree. The Linux x64 package uses the browser-only host role and has no desktop native binaries.
3. Upload the archives to immutable HTTPS paths at the pinned release origin. Current paths use `https://personal-commands-connection.vercel.app/releases/`. Publication rejects redirects, missing files, changed bytes and unpinned origins.
4. Create a local plan with exactly `releaseId`, `sourceCommit`, `sequence`, `channel`, `accountId`, `deviceIds`, `issuedAt`, `expiresAt` and `artifacts`. Use a new monotonic sequence for a new approved release, never merely to retry a request. An offer may live for at most seven days; the release service renews the same approved bytes at a higher sequence for long-offline catch-up.

Each artifact has exactly these fields:

| Field | Meaning |
| --- | --- |
| `platform`, `arch` | `darwin`/`win32` with the qualified architecture, or `linux`/`x64` for the browser worker |
| `format`, `url` | `tar.gz` and the immutable pinned HTTPS URL |
| `runtimeRoot`, `archivePath` | Absolute local paths to the prepared tree and its archive |
| `nativePins` | Trusted Mac `{root, files}` pins; `null` for Windows and Linux |
| `componentBaseline` | Windows protected component baseline described below; `null` for Mac and Linux |
| `qualification` | Source-bound local qualification record |

The `qualification` record has `schemaVersion: 1`, `kind: "local-fleet-release-qualification-v1"`, `sourceCommit`, `platform`, `arch`, `treeDigest`, `archiveSha256`, `result: "passed"` and a positive integer `checks`. The publisher verifies the identity and byte bindings. This local owner-authored record is not a cryptographic attestation that tests ran.

Windows `componentBaseline` contains `schemaVersion: 1`, `kind: "installed-protected-components-v1"`, the observed `deviceId`, its installed `sourceCommit`, and exact `{path, sha256, size}` rows for `protectedWindowsComponentPaths` exported by `fleet-release-publication.mjs`. These cover the protected ProcessHost and ten maintenance/admin PowerShell files. A changed protected component is blocked with `FLEET_PROTECTED_COMPONENT_UPDATE_REQUIRED`. The CLI has no bypass flag. A separately implemented trusted verifier may accept an independently verified protected upgrade receipt; ordinary source publication does not establish that upgrade. The output reports which device baselines were checked and does not imply coverage of every Windows device.

## Sign and publish

The public trust file supplies the configured key ID, public Ed25519 key, owner account digest and allowed artifact origins. Keep the private signing key outside the repository. On Windows the current provisioned signing key is protected by CurrentUser DPAPI; its decrypted value is consumed only in memory and never placed in arguments or output.

```powershell
node agent/scripts/publish-fleet-release.mjs prepare --plan 'C:\Release QA\plan.json' --trust 'C:\Private Release State\signer-public.json' --signing-key-dpapi 'C:\Private Release State\release-signer.dpapi' --out 'C:\Release QA\release-envelope.json'

node agent/scripts/publish-fleet-release.mjs publish --envelope 'C:\Release QA\release-envelope.json' --trust 'C:\Private Release State\signer-public.json' --receipt 'C:\Private Release State\publication.json' --owner-file 'C:\Private Device State\cloud-service.dpapi' --hub-url 'https://personal-commands-connection.vercel.app'
```

The output envelope path must be new. The owner credential file is supplied explicitly; the script does not search for credentials. The owner token's digest must match the pinned account and the service origin must match public trust before any authenticated request. Plain private PEM files are supported with `--key-file` for an explicitly chosen platform signing environment.

The private local publication receipt contains the exact signed envelope and release identity, never an owner credential. If publication loses its response, run the same `publish` command with the same envelope and receipt. It first reconciles the current cloud digest, then may repeat that exact idempotent publication. It never re-signs, increments the sequence, or invents a replacement release to retry. An expired unconfirmed envelope remains unresolved rather than becoming an automatic downgrade.

## New Windows installations

Prepared public payloads include `protocol/fleet-release-trust.json`, containing only global public keys, service/artifact origins and the development channel. After a genuinely new durable enrollment, `enroll-cloud-device.mjs` obtains a signed exact-device offer and verifies that the installed prepared tree matches it before creating updater configuration. An existing enrollment, running worker, prior watermark, existing bootstrap, Stop or privacy marker cannot be overwritten by this first-install path.

If setup loses a response after enrollment is saved, it reports enrollment separately from updater setup. Do not consume another invitation. An owned `fresh-fleet-bootstrap.json` intent permits the explicit `--resume-fleet-bootstrap` action using the same device, code tree, trust and metadata session. Once an offer is saved, resume keeps that exact envelope. A committed bootstrap with a lost final local receipt is reconciled without another announcement. Changed identity, stale package, observed worker or prior selection remains a refusal.

An assigned cloud release is not proof of device activation. Verify the fleet report's actual runtime source, supervisor source/tree and any busy, offline or protected-component deferral. A public installer must be rebuilt and independently checked against its prepared artifact before the website's download manifest is promoted; the publisher does not claim that separate installer result.

## Existing owner installations

An older enrolled agent needs one explicit adoption transaction before it can receive automatic updates. Do not manufacture fresh-enrollment intent, consume another invitation, delete old observations or reset a channel watermark. Stage and verify the prepared package first, then retire the exact old OS worker at idle while preserving its service definition and controls.

`agent/scripts/adopt-existing-fleet.mjs` accepts explicit absolute `--offer`, `--installed-root`, `--state-dir`, `--connection-state-dir` and `--kill-switch-file`, plus the approved `--account-id` and `--runtime-role`. Mac also requires `--native-pins`; the Linux browser service requires `--connection-file`. Its public offer must be signed for exactly that existing device and match the prepared package source/tree. The helper validates private, owned directories before the ordinary configuration loader, acquires the real device authority, rechecks connection identity and owner controls, and publishes configuration exclusively. An identical committed write can reconcile a lost local result; a different bootstrap or prior update/custody/dispatch history is refused. Existing Full, administrator enrollment and operation receipts remain unchanged. The helper never starts, stops, enrolls or announces a service.

Run adoption under the same actual user, HOME, state and configuration as the existing worker. For the Linux service, retain its original systemd environment without exporting credentials. After adoption, start the verified installed entry and inspect actual child/supervisor provenance, mode and cloud observations. If startup is uncertain, reconcile the exact worker, custody and history before rollback; restoring an OS task alone is not proof that no new work was admitted. Retain previous code and recovery evidence.

The obsolete public `Install.ps1` source-ZIP/npm route and its builder now refuse to install or rewrite an old pointer. They direct users to the current Windows installer page and preserve the one-use connection file. Historical immutable archives are retained.
