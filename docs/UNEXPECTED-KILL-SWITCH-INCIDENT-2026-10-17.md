# Personal Commands — Unexpected kill-switch activation investigation

Date: October 17, 2026. Status: **source repair prepared in an isolated GitHub branch; NOT installed on the owner's Mac**.

## Observed behavior

The existing connected Mac agent's read-only `system.health` returned `ok:true`, effective `mode:"full"`, owner trust active, and `killSwitchActive:true`. The owner explicitly reports never activating the emergency stop. Normal tool calls are blocked with `KILL_SWITCH_ACTIVE`, as designed. Do **not** bypass this block via another computer connector.

## Concrete source defect found

Before this patch, `agent/scripts/live-validation.mjs` wrote the literal string `live-validation` directly to the installed owner's `~/.komlan-agent/KILL_SWITCH` file, then removed the file in a JavaScript `finally` block. Meanwhile, `agent/src/runtime.mjs` polls the stop approximately every 100ms and terminates running managed sessions with `SIGKILL` when it detects the marker. `SIGKILL` cannot run JavaScript cleanup. If the validation script is itself launched through the managed process path—or otherwise terminated before cleanup—the test marker can remain indefinitely and appear as an owner-activated emergency stop. This is a **plausible, demonstrable race**, not yet a proven historical explanation for this particular marker.

`agent/src/policy.mjs` previously computed the boolean state from `fs.access` and returned active on any failure other than `ENOENT`. The boolean does not reveal whether a marker exists, its source or its modification time.

## Source-only changes on this branch

1. **Remove all live-owner marker writes from automated live validation.** Add a read-only `system.health` preflight before creating QA artifacts. A legitimate active stop aborts QA rather than being toggled or worked around.
2. **Add a read-only `killSwitchStatus(config)`** that distinguishes absent marker, present marker, legacy `live-validation` payload, symlink and unreadable state, while always treating any present/unreadable marker as active. It returns only a category and modification timestamp, not arbitrary file contents or credential data. Existing `killSwitchActive(config)` remains a fail-closed boolean.
3. **Expose `killSwitch` diagnostics in `system.health`** while retaining the existing `killSwitchActive` field and avoiding changes to authorization and remote commands.
4. **Add isolated unit regressions** with temporary state directories; no test reaches the owner's real emergency-stop path.

These are **GitHub source changes only**. The current Mac release is `55df73d15413e0633cd7beec63035cc072573247` (at incident time), and the last known GitHub QA branch base is `2990c9e8be33aa112551703a1e535af305bddbeb`. The installed Mac also has unpublished local work; do not automatically merge this remote branch into local `main` or overwrite it. Reconcile by fetching/cherry-picking after legitimate local recovery and run full source, immutable preflight/rollback and connected-tool acceptance.

## Owner-local diagnosis and recovery

The **local person using their Mac** should first verify the exact effective stop marker. The default path is `$HOME/.komlan-agent/KILL_SWITCH`; a custom `AGENT_STATE_DIR` or `KILL_SWITCH_FILE` environment setting can override that.

Read-only Terminal checks on the Mac:

```sh
ls -ldT "$HOME/.komlan-agent/KILL_SWITCH"
stat -f 'Type: %HT  Modified: %Sm' -t '%Y-%m-%d %H:%M:%S' "$HOME/.komlan-agent/KILL_SWITCH"
cat "$HOME/.komlan-agent/KILL_SWITCH"
```

An exact marker containing `live-validation`, particularly with a modification time near the interruption, strongly supports the orphaned automated-QA-marker hypothesis, although it cannot prove the originating process identity. If the marker is absent, unreadable, a symlink, or contains other content, inspect the effective configured path and local audit details instead of guessing.

**After the owner verifies it is an unintended QA marker, only the owner at the Mac should clear it** using the trusted local kill-switch-off script or an exact, intentional removal of the checked marker. Never remove an unknown or potentially genuine emergency stop automatically. After local recovery, call `system.health` again from ChatGPT to prove the result. Do not ask the owner to share passwords, bearer tokens, or other secrets.

## Unverified until recovery

We have not inspected the live marker bytes, type, modification time or local process/audit history. Therefore we cannot conclude which process activated it or that the trigger was definitely `live-validation.mjs`. The separate branch has not run its new unit suite on the owner's Mac or been installed. The only observed claim is that the agent is currently healthy but emergency-stopped.

No active policy restriction was weakened, no emergency file was removed, and no alternate remote computer path was used.
