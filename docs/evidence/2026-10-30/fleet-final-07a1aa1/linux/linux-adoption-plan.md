# Linux browser-service adoption transaction (prepared, not executed)

The live service remains untouched. The final frozen Linux candidate is qualified; run this transaction only after the root operator supplies the approved published exact-device signed initial offer. The earlier 0174bb0 artifact is superseded.

## Observed existing installation

- Device: `b4ff2339-14ae-46a1-a4c7-e4de031bba66`, host `142.93.12.231`.
- Service: `pc-browser-worker.service`, current PID `127454`.
- User/group: `pc-browser`, UID `999`, GID `988`, home `/var/lib/personal-commands-browser`.
- Original source: `/opt/personal-commands-browser-abf91f4/agent`, commit `abf91f451f57bf6e1ecd89cb0893a3f66049d6e3`.
- Original command: `/usr/local/bin/node scripts/browser-worker.mjs`.
- Runtime state: `/var/lib/personal-commands-browser/runtime`.
- Connection state: `/var/lib/personal-commands-browser/device`; existing private connection file `connection.json`. No credential contents were read or copied by this workstream.
- Relay service: `pc-browser-relay.service`, PID `31927`; leave it running and untouched.
- Main unit: `/etc/systemd/system/pc-browser-worker.service`.
- Four existing overrides: `zz-native-additions-20261025.conf`, `zzz-browser-toolbar-20261025.conf`, `zzzz-browser-toolbar-final-20261025.conf`, `zzzzz-browser-toolbar-reconciled-20261025.conf`. Preserve all four.
- `EnvironmentFiles` is empty. Environment is inline in the existing service. No environment values were read. Type is `simple`; no ExecCondition, ExecStartPre or ExecStartPost is configured; RemainAfterExit is `no`; Restart is `on-failure`; TimeoutStop is 30 seconds.
- Read-only authority proof at 11:57:11 UTC: UID999 HOME resolves to `/var/lib/personal-commands-browser`; its default key `personal-commands:linux:/var/lib/personal-commands-browser` hashes to loopback TCP49066, observed held by current worker PID127454. No authority acquisition or control change was attempted.

Because there is no EnvironmentFile, a separate transient unit cannot reproduce the exact service environment without reading/copying inline values. Use the same existing unit for a temporary oneshot adoption phase. This lets systemd retain its own existing environment and UID without exporting secrets.

## Inputs and receipt required before starting

Keep a root-owned operation record outside source/state, containing the operation UUID, final full commit, Linux archive SHA256/bytes/tree digest, signed offer file SHA256, publisher signature verification result, exact expected device, package/CLI/entry hashes and both owned drop-in content hashes. None of these inputs contains device credentials.

Node 24.22.2 is already prepared under the owned QA root:

- Vendor archive: `node-v24.22.2-linux-x64.tar.xz`, 32,039,312 bytes, SHA256 `48cc0e21e048790e54c0cf5749c2725005313d652651c40b7a21feb9697aaf75`, verified before extraction/execution.
- Node binary: 126,881,248 bytes, SHA256 `904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52`.
- Matching LICENSE: 157,609 bytes, SHA256 `5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace`.

Final qualified candidate:

- Commit: `07a1aa112e822bdd1e599314246e841522ea9aea`.
- Archive: `linux-runtime-07a1aa1-node24.22.2.tar.gz`, 50,112,190 bytes, SHA256 `20b48b3f505ac701dbedf3a48ca15ab6ecf2cdfb3a37abe69fac9d88fc0e93f1`.
- Tree digest: `cecedf7646aaa78097cb7bfdd687669f0c9e3d9d283db5b2a6292fc122301696`.
- Qualified prepared root: `/var/tmp/pc-fleet-updater-20261030-linux-qa-9260f8bd/builds-07a1aa112e82-node24-22-2/pc-executable-build-VAydfk`.
- Proposed installed code root: `/opt/personal-commands-browser-fleet/releases/07a1aa112e822bdd1e599314246e841522ea9aea/cecedf7646aaa78097cb7bfdd687669f0c9e3d9d283db5b2a6292fc122301696`.
- Adoption CLI SHA256: `3b5f748118e52be4e80c84e256fd3de85e74693ab8eb3b1e968fef7d8a9069da`.
- Browser start script SHA256: `e64b3218e1e9f4612fac8dfb45f63b56c352d41401eb8784ea3564369d0f9e25`.
- Browser installed entry SHA256: `6ee7a3361c9f1e5301859b173fa48eaa3e01d0d1e0e9f4a94a8afbf86550bf50`.
- Supervisor entry SHA256: `351d5c4af74c2c0ed557f1360e09187b4a952009065bd84eb3817341f2611f6e`.

The published exact-device offer, account hash and final owned drop-in hashes remain pending. Do not substitute synthetic QA offers.

## Phase 1: stage and prove idle

1. Verify the final Linux artifact through the actual signed offer, archive/tree association, executable profile and mode checks. Stage it under a new versioned code path, for example `/opt/personal-commands-browser-fleet/releases/<full-commit>/<tree-digest>`. Keep it outside both existing runtime and connection state. Its signed contents must include the browser installed entry and the exact reviewed adoption CLI (or keep that CLI in a separately hash-bound frozen operator source tree). No npm, build, enrollment, owner token or credential export occurs in the installed package.
2. Keep new operation inputs/receipts in a separate owned directory, not inside the signed code tree. Files needed by the helper must be readable by UID999. Package modes/ownership must support UID999 execution and pass the actual verifier. Do not recursively chown or chmod existing profile/connection/relay directories.
3. Record current unit/drop-in path/inode/size/mtime metadata, current worker/relay PIDs, and verify no new later-sorting override has appeared. Confirm the planned new drop-in path is absent.
4. Freshly check actual browser workload and owner Stop/privacy/pause state. The prior observation of zero Chrome is historical. Abort/defer if active or unknown. Do not close another person's browser or clear any control to manufacture idle.
5. Stop only `pc-browser-worker.service`. Confirm its old PID is gone and the actual original authority can be acquired by the reviewed helper under UID999. Do not stop the relay. An unknown stop outcome must be reconciled, never blindly repeated or followed by a new executor.

## Phase 2: same-unit oneshot adoption

Use a fresh exclusive last-sorting file:

`/etc/systemd/system/pc-browser-worker.service.d/zzzzzz-personal-commands-fleet-20261030.conf`

It must sort after all four observed overrides. Create it only if absent; record its inode and exact expected hash. Do not overwrite a pre-existing unrelated file.

The temporary content has this shape, with finalized absolute paths and reviewed systemd quoting:

```ini
[Service]
Type=oneshot
RemainAfterExit=no
Restart=no
WorkingDirectory=<FINAL_CODE_ROOT>
ExecStart=
ExecStart=<FINAL_CODE_ROOT>/runtime/node <FROZEN_ADOPTION_CLI> --offer <SIGNED_EXACT_DEVICE_OFFER> --account-id <APPROVED_ACCOUNT_HASH> --installed-root <FINAL_CODE_ROOT> --state-dir /var/lib/personal-commands-browser/runtime --connection-state-dir /var/lib/personal-commands-browser/device --kill-switch-file <EXACT_EXISTING_STOP_PATH> --runtime-role browser-only-worker --connection-file /var/lib/personal-commands-browser/device/connection.json
```

The exact Stop path must match the existing service configuration; do not infer an unset override or clear a marker. To avoid inspecting/exporting inline environment, a separately hash-bound owned Node wrapper can run in this same oneshot, check UID999/HOME and the expected state/connection paths, then call the packaged exported `adoptExistingFleetMain`. It derives the Stop argument internally from `process.env.KILL_SWITCH_FILE` or the ordinary default `path.join(process.env.AGENT_STATE_DIR,'KILL_SWITCH')`, validates an absolute path, and emits only the helper's sanitized result. It must call the CLI guard before any `loadConfig` invocation. Keep that operator wrapper outside the signed tree; its only inputs are the reviewed public code root, offer/account and exact expected local paths. No environment values or credentials are printed or copied.

Systemd keeps the existing inline environment, User, Group, HOME and other limits. Do not add new Environment entries or change the connection/state paths. Do not print or export the environment. Preserve unit StandardOutput, or direct only this oneshot's sanitized JSON result to a precreated owned mode0600 receipt using a reviewed supported systemd output setting.

After daemon-reload, verify effective ExecStart/WorkingDirectory/Type/User/Group and that this owned override is last. Start the service once. The helper performs no cloud announce, enrollment or worker startup. Its successful sanitized receipt must say `configured:true`, exact device/source/runtime role, `serviceStarted:false`, `fullControlChanged:false`, and `administratorEnrollmentChanged:false`. Confirm the unit exits inactive with success.

The helper must reject a still-held authority, prior selection/custody/dispatch, Stop/privacy/pause, a foreign bootstrap, a changed connection, wrong signature/account/device/tree or an expired offer. Never delete such evidence to make it pass.

## Phase 3: activate the final browser entry

Atomically replace only the just-created owned drop-in, after rechecking its inode/content hash, with:

```ini
[Service]
Type=simple
RemainAfterExit=no
WorkingDirectory=<FINAL_CODE_ROOT>
ExecStart=
ExecStart=<FINAL_CODE_ROOT>/runtime/node <FINAL_CODE_ROOT>/scripts/start-browser-device.mjs
```

This restores the original `Restart=on-failure` by omitting the temporary override. The oneshot adoption command is absent on future restarts. Preserve original systemd environment, limits, service user and every old override. Reload and read back effective command/type/identity before starting. Start once; reconcile any unknown result using service PID, status and exact-source health.

Verify actual child and supervisor provenance separately, Node24.22.2, browser-only role, exact 13-tool catalog, no desktop/admin/task/routine capability, fresh actual Chrome startup, unchanged device identity and connection/profile/relay ownership. Check clean fixture cleanup and non-root Chrome renderer sandbox. Verify all desired/observed release receipts agree through the shared cloud updater. Preserve prior durable browser/operation receipts; unknown operations require reconciliation rather than replay.

## Rollback ownership and failure rules

- Before the final worker starts, the original service files and four overrides are untouched. Remove or quarantine only the owned new drop-in after matching its expected inode/hash, reload, and verify the original effective command. A newly created bootstrap can be left for explicit recovery, or removed only if its exact transaction-owned identity/hash is proven and no selected release/dispatch/custody state has been created. Never clear unknown or foreign history.
- Once the final worker might have admitted work, do not blindly remove its configuration and restart the legacy worker. First reconcile whether any child/transport remains active, require clean retirement/custody proof and verify no unresolved operation can replay. Use the updater's authenticated retained-selection recovery where appropriate. Preserve its watermark and receipts.
- Do not delete the original source, package, profile, connection or relay files. Do not change permissions to bypass failures. Retain the new signed package and sanitized operation receipt for review/recovery.
- Any lost tool/SSH response is an unknown outcome. Inspect the exact owned file/service/PID/receipt before the next mutation.

No phase above has been executed by this workstream.
