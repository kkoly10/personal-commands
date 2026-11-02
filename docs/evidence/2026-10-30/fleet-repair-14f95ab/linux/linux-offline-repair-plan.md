# Linux A07 → D14 operator repair plan (not activated)

This plan is limited to existing device `b4ff2339-14ae-46a1-a4c7-e4de031bba66`, the actual `pc-browser-worker.service`, UID999/GID988, and its original HOME/inline environment. It neither changes the relay nor changes local controls or enrollment. Root must provide the published exact-device sequence2 offer and explicit activation GO before any service mutation.

## Fixed candidate

- Frozen source: `14f95ab880e44c37c0513ad767d16d2220e2d550`.
- Archive: `personal-commands-14f95ab880e4-linux-x64.tar.gz`,50,119,475bytes, SHA256 `e7192ba2db576da9d31e2e30091039febff2bad2cb476b61b8a5c8fed065984d`.
- Prepared tree: `ca2680c2138b03e61b43885ee67c9a3fcb679f4fefe11e796cddb94ea24f9117`.
- Final candidate root: `/opt/personal-commands-browser-fleet/releases/14f95ab880e44c37c0513ad767d16d2220e2d550/ca2680c2138b03e61b43885ee67c9a3fcb679f4fefe11e796cddb94ea24f9117` (not published to this path yet).
- Node24.22.2 SHA256 `904a6d3484241d466989f9df9ba3aab822b1496191bdb28230eb491a55c32a52`; LICENSE SHA256 `5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace`.
- Repair CLI SHA256 `ebd08b448db83ed27c4acf4736393822eab2fc9d5271b8520d1dec109f0e9f31`.
- Package is Linuxx64, native[],1976 regular files, UID999,0600/0700 strict profile. Exact source/package/lock and real isolated host qualification are recorded separately. Unit-test cold-verifier injections are not actual same-unit acceptance.

## Preservation and fresh preflight

1. Retain the original A07 root and all original worker/relay service files. Hash/inode-check those files and the one operator-owned fleet override. The existing owned override is `/etc/systemd/system/pc-browser-worker.service.d/zzzzzz-personal-commands-fleet-20261030.conf`, with A07 final body SHA256 `0d0ee89479ec9e50c20e2dda25cfdf29ab02f21380c6a892769e739ce2732f29`.
2. Stage the exact published offer and archive privately. Verify the bundled public trust, exact-device signature, sequence2, account/channel, source, archive size/SHA and materialized tree. Use the actual executable archive verifier as UID999. Publish only to the exact new candidate root using exclusive owned placement. Preserve the old root and every state/history file.
3. Collect a fresh health/idle receipt under root's exclusive Linux-tool ownership, and independently capture current channel SHA, dispatch states, every browser-receipt SHA, control markers, credential metadata only, and actual monitor/supervisor/execution PID generations. The last known topology is154467→154875→154914, all UID999/A07Node; it must be re-observed rather than assumed.
4. All six browser lifecycles are now truthfully closed. Four closed unknown-outcome tombstones must remain byte-for-byte intact. The supported disconnected-session recovery/close retained all four original actions and added only its local recovery outcome; original5345bytes remain privately preserved. No history deletion or unknown-outcome replay is permitted.
5. Require Chrome0 and every global RPC receipt completed; no unresolved/awaiting/unknown dispatch, task, routine, download or other external operation. Record full old channel checksum and HWM1/digest; do not change the watermark. Last known channel SHA256 is `233a3f55511c9392d563eb5fe9edbefddfb5f3970325ce6db8bee88961b57f78`. Refuse any unexpected change.
6. Preserve the same actual Stop path. The existing adoption wrapper already refused relative custom Stop paths. Resolve this prerequisite from the trusted original service context without printing environment values; do not guess a changed Stop path. The default is `/var/lib/personal-commands-browser/runtime/KILL_SWITCH` only when no custom path is configured.

## Authorized same-unit maintenance boundary

7. After explicit GO, stop only `pc-browser-worker.service`. Check the exact captured `/proc` startTicks generations are gone and Chrome remains absent. The A07 closed-journal defect may prevent a clean retirement receipt: this is a documented operator-observed cold boundary, never a fabricated `clean:true` custody result. Refuse unresolved issued cloud work. An observation is not an atomic legacy ingress fence.
8. Write a new private UID9990600 proof file whose only keys are `cgroup` and `retiredProcesses`. Use the real cgroup `/sys/fs/cgroup/system.slice/pc-browser-worker.service` and exactly captured `{pid,startTicks}` rows. No substitute cgroup or fabricated process generation is allowed.
9. Replace only the already-owned fleet override, by checked-hash atomic rename, with a reviewed temporary oneshot. Keep the same actual unit, User,Group,HOME,inline environment, Stop/privacy controls and all other overrides. Override Type=oneshot,RemainAfterExit=no,Restart=no,WorkingDirectory=Droot, and reset ExecStart before setting the **direct** packaged command below. No wrapper or extra process may remain in the cgroup. Do not export or duplicate service environment values.

```text
Droot/runtime/node Droot/scripts/repair-offline-fleet.mjs --offer ABS_PUBLIC_SIGNED_OFFER --account-id 53e31f249725e073d9aea176bea6d9f50e0d287b13bb002103379fa43fb9da7b --installed-root Droot --state-dir /var/lib/personal-commands-browser/runtime --connection-state-dir /var/lib/personal-commands-browser/device --connection-file /var/lib/personal-commands-browser/device/connection.json --kill-switch-file ACTUAL_EXISTING_STOP_PATH --expected-channel-sha256 FRESH_A07_CHANNEL_SHA --repair-id STABLE_REPAIR_UUID --cold-process-proof ABS_PRIVATE_PROOF
```

10. `daemon-reload`, verify the exact effective direct command and unchanged original files, then start this exact existing unit. The real CLI independently requires nonroot UID, bundled Node/CLI path, no preloads/execArgv, private paths, connection identity, actual cgroup containing only itself, retired generations absent, Chrome0, authority custody, unchanged controls/history, old signed A07 tree and higher signed exact-device D offer. Collect only the new invocation's structured receipt, not arbitrary old logs.
11. Reconcile the exact repair record and channel publication. It must retain the old channel privately, advance the watermark to2, select the signed D tree with its operatorRepairId, and preserve browser/RPC/idempotency/old-custody files. A failed or lost result is not authorization to reset history, re-sign, increment sequence or invent another repair ID. Reconcile/resume only the same checked inputs and ID. No automatic rollback to A07 is permitted after advancing the channel.

## Final normal start and acceptance

12. Atomically replace only the owned oneshot override with Type=simple,RemainAfterExit=no,WorkingDirectory=Droot,ExecStart reset then `Droot/runtime/node Droot/scripts/start-browser-device.mjs`. Omit Restart override so the original Restart=on-failure remains effective. Verify exact command, UID, original overrides/environment/relay hashes, then start normally.
13. Actual D monitor ancestry is required. Startup must verify the immutable repair record and history before effects, commit fresh D custody, and remove selected.operatorRepairId before admission. That consumption is irreversible. A later unclean D exit uses normal custody recovery; the archived A07 record cannot excuse it. A pre-enable retry is permitted only under the code's exact same binding/history rules.
14. Verify fresh native health and cloud observations: D monitor,supervisor,execution source/tree; Node24.22.2; strict13 tools; unchanged device identity/controls/relay; RPC no unknown; original browser histories unchanged. Only after acceptance should root authorize a new owned browser fixture and subsequent real automatic busy/offline update proof.

No activation has been performed under this plan. Public website installer promotion and fleet automatic-delivery acceptance remain separate claims.
