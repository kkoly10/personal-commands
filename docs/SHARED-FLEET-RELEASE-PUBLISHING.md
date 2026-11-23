# Publishing one shared fleet release

Use one approved source commit for all platform artifacts. A source push and a direct one-device installation do not publish a fleet release. The current lane is `owner-development` for the owner's computers and browser worker.

The publisher is `agent/scripts/publish-fleet-release.mjs`. It has separate `prepare` and `publish` actions. Preparation writes a new signed envelope only after local source, inventory, executable profile, archive and qualification bindings pass. Publication independently downloads each hosted artifact without credentials or redirects and checks the exact signed size and SHA-256 before assigning the release through the existing owner API. It does not enroll devices, choose Full Control, enroll an administrator, replace code roots or change OS permissions.

## Prepare the artifacts

1. Freeze and qualify the same full 40-character source commit on the applicable local Mac, Windows and Linux targets. Preserve source-bound evidence and explicit skips.
2. Build inventoried platform packages with bundled Node and locked dependencies, then apply `prepareExecutableReleasePackage`. Archive the prepared tree, including `EXECUTABLE.json`, without changing its inventory. Mac native identity pins must match the retained trusted native helper tree. The Linux x64 package uses the browser-only host role and has no desktop native binaries.
3. Upload the archives to immutable HTTPS paths at the pinned release origin. Current paths use `https://personal-commands-connection.vercel.app/releases/`. Publication rejects redirects, missing files, changed bytes and unpinned origins.
4. Create a local plan with exactly `releaseId`, `sourceCommit`, `sequence`, `channel`, `accountId`, `deviceIds`, `issuedAt`, `expiresAt` and `artifacts`. Use a new monotonic sequence for a new approved release, never merely to retry a request. An offer may live for at most seven days; the release service renews the same approved bytes at a higher sequence for long-offline catch-up.

Protocol v1's original release IDs keep the shared-compatible-fleet behavior: when the cloud has its configured signer, it can derive exact-device offers for other enrolled compatible computers. A release ID beginning `targeted-v1-` opts into a listed-device rollout. The ID and `deviceIds` are both inside the owner-signed payload; the cloud may derive an offer only for a listed ID, and a database offer guard enforces the same boundary. This preserves older releases while allowing a staged rollout without changing the already-installed protocol v1 verifier. A computer enrolled after publication is also excluded unless its ID was already listed. It needs a later signed release that lists it. Because the channel has one current head, an excluded computer receives no new offer from an earlier release while the targeted release is current; its already-installed runtime continues. Before signing, inspect the prepared publication's `audienceScope` and `approvedDeviceIds` summary; a one-device `deviceIds` list on an ordinary release ID does **not** restrict the cloud signer.

An `owner-development` release whose ID begins `targeted-v1-windows-recovery-` can contain just one Windows x64 artifact for one enrolled Windows device. The package must include the v2 Windows cold-recovery coordinator and its verified proof, recovery and launcher files. All eleven protected components must match the observed installed baseline for that device. The local publisher verifies the qualified package and archive. The cloud verifies the hosted archive before assignment. Cloud preparation also requires fresh protected readback from the target device. For an offline target, the local owner publisher uses the independently collected installed baseline.

A later Mac or full-fleet plan still advances from the current channel head. If a Windows recovery is current, cloud preparation verifies Mac native continuity from the latest earlier published release containing the matching Mac architecture. That historical release supplies the verified Mac baseline. The current head retains control of offer assignment and release sequencing.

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

### Legacy Mac cold adoption

For a legacy Mac worker whose historical journal counts prevent orderly retirement, `agent/scripts/mac-cold-fleet-adoption.mjs` provides `--mode preflight`, `commit`, and a narrowly bounded `rollback`. It takes the same adoption arguments above, plus `--expected-old-source` (40 lowercase hex) and `--expected-old-pid` (the previously observed worker PID). Rollback also requires `--expected-bootstrap-sha256` from preflight. The signed `--offer` must name only this already enrolled Mac and match the verified installed tree and native pins. Obtain it through an owner-authenticated exact-device derivation of the current approved release; do not announce a replacement device session or reveal the device token to an operator. Do not start the old service while the preflight/commit or rollback command is running.

After independently checking the Mac's current Full/Stop/Private state, operation receipts, cloud requests and old PID, stop the existing `com.komlan.computer-agent` LaunchAgent under its actual user. The helper requires that its unchanged owner-only plist still points at the expected old source, that launchd no longer has that label loaded, and that the expected PID has exited. It then holds the normal device authority and checks the exact connection identity, owner controls, absence of prior release/dispatch/custody/staging selection, signed offer and prepared tree. Preflight returns the expected bootstrap SHA without publishing. Commit rechecks and publishes only the exact bootstrap; it never changes Full, Stop, privacy, connection, receipts, code root or launchd state. Starting the existing plist after commit runs the fleet bootstrap. Verify the new supervisor and device observations before declaring the adoption complete.

If commit has finished but no new worker has been admitted, leave the LaunchAgent stopped and run rollback with the preflight SHA and the original exact inputs. The helper accepts a retained offer after expiration solely for this rollback, proves the unchanged bootstrap bytes, identity and absent selection/dispatch/custody/staging history under device authority, hard-links an owner-only byte-for-byte backup and removes only the bootstrap. It does not erase historical journals. A changed bootstrap, active worker or any admission evidence blocks rollback; use the selected release's custody and recovery path instead. The launchd stopped check and device authority guard against concurrent starts, but they are not an atomic lock with launchd, so keep the service stopped until the operation and its readback finish.

The obsolete public `Install.ps1` source-ZIP/npm route and its builder now refuse to install or rewrite an old pointer. They direct users to the current Windows installer page and preserve the one-use connection file. Historical immutable archives are retained.

## Bounded offline repair of the first Linux installed host

The initial Linux browser host at `07a1aa112e822bdd1e599314246e841522ea9aea` incorrectly counts closed browser uncertainty tombstones as active resources. That can prevent both its next update and clean custody retirement. Changing its bootstrap root, deleting history or treating a forced process exit as a clean runtime retirement is not a repair. `scripts/repair-offline-fleet.mjs` is a local operator maintenance path for that exact source and the existing Linux x64 browser-only service. It is not an MCP tool, a cloud force-update flag or a desktop migration.

Stage and independently verify the approved higher-sequence executable package and exact-device signed offer first. Preserve the existing connection, runtime state, owner controls, service environment and all original service files. Before stopping anything, record the exact current channel SHA-256 and old monitor, supervisor and execution process generations. Resolve any actually disconnected browser separately through supported recovery/close tools without replaying old navigation or website operations; retain the original bytes privately and document the truthful lifecycle transition. The repair itself requires every browser receipt to be closed, preserves all operation outcome tombstones and refuses every noncompleted global RPC receipt. Other unsupported or active operation journals also refuse.

Run the helper only after the independently reviewed service transaction has stopped the exact old generations and verified that no claimed cloud request or external operation remains unresolved. The CLI must run as the original non-root service user, with the same HOME and original inline environment, as a temporary oneshot in **the existing `pc-browser-worker.service` unit**. Its real cgroup `/sys/fs/cgroup/system.slice/pc-browser-worker.service` must contain only the maintenance CLI. Do not create a substitute empty cgroup directory. The bundled D Node and CLI must belong to the same verified target package; Node preloads and alternate execution arguments are refused. The helper independently checks actual process generations, owned executable/argument paths, Chrome absence, the real device authority, private directory ownership, connection identity, controls and complete bound history inventories before publishing anything. It never changes the OS security policy, starts a service or writes a `clean:true` runtime custody receipt.

The private `--cold-process-proof` JSON has exactly this shape; `startTicks` is Linux `/proc/<pid>/stat` field 22 captured before retirement, not a wall-clock timestamp:

```json
{"cgroup":"/sys/fs/cgroup/system.slice/pc-browser-worker.service","retiredProcesses":[{"pid":123,"startTicks":"456"},{"pid":124,"startTicks":"457"},{"pid":125,"startTicks":"458"}]}
```

All file arguments are absolute. Use the package's `runtime/node` to run:

```text
scripts/repair-offline-fleet.mjs --offer ABS --account-id SHA256 --installed-root ABS --state-dir ABS --connection-state-dir ABS --connection-file ABS --kill-switch-file ABS --expected-channel-sha256 SHA256 --repair-id UUID --cold-process-proof ABS
```

Supply the exact existing Stop path and connection file; do not export credentials or invent fresh enrollment. Under the held device authority the helper compares the current channel to the expected SHA, validates the old signed selection and complete old/target package trees, verifies the higher signed offer against the existing watermark, archives the previous channel bytes in a separate private typed repair record, rechecks identity/controls/history/cold state, and atomically publishes the new signed selection with `operatorRepairId`. Existing watermarks can advance but never reset or decrease. Browser, RPC, idempotency and old custody files remain unchanged. The record describes an operator-observed cold boundary and explicitly makes no old-runtime clean-custody claim.

After a lost acknowledgement, inspect the exact repair record, channel and service state. Reconcile or resume with the same repair ID, expected old checksum and signed offer; do not increment the release, overwrite a foreign selection or delete a receipt. A conflicting channel or changed history refuses. The final service definition must launch **D's `runtime/node` and D's `scripts/start-browser-device.mjs`**, preserving the original user/HOME/environment and other overrides. Startup binds the actual D monitor executable/UID and re-verifies the repair record and immutable inventories before admission. A repair-selected pre-enable staged retry is allowed only while that exact binding remains valid; other partial failures can still require explicit recovery.

Normal runtime enable commits a fresh D custody ID and removes `operatorRepairId` from the selected state **before** admitting effects. That is the irreversible consumption boundary. Any later unclean D exit uses ordinary custody recovery; the archived A repair record cannot excuse it. Actual same-unit Linux `/proc`/cgroup acceptance remains separate from unit tests that inject a cold-boundary verifier.
