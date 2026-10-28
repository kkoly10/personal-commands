# Windows authorized password input

## Root cause and observed state

The owner reported that authorized password entry was refused despite Full Control. The Windows native provider independently rejected every password control in both `set_text` and `type` with `PASSWORD_CONTROL_UNAVAILABLE`. These guards originated in `ff94a9771699c021f9f2b000cb8fe2e1c2f675c4` on October 18 and remain in private repository `main` baseline `ad8f062` after PR 72. They are not a recent cloud-routing regression.

The separately installed Windows PC was observed healthy at private source `f30ca0a04aa8`, with Full Control and no active Stop. That installed source is distinct from this candidate worktree. Qualification uses synthetic fixture credentials only; actual account credentials are excluded from source, evidence and test logs.

Earlier commits `2607398`, `85b5488` and `91c03b9` masked Windows password-control text, preserved exact targeting, and projected the boolean `secureInput` flag. They did not remove the input prohibition. [PR 69](https://github.com/kkoly10/personal-commands/pull/69) concerns bounded native error diagnostics; [PR 70](https://github.com/kkoly10/personal-commands/pull/70) adds separate Mesh KVM cloud bindings. Both were open when inspected. [Merged PR 72](https://github.com/kkoly10/personal-commands/pull/72) repairs browser routing/preservation and signed Windows dispatch. None supplies this password-input correction or establishes its deployment.

## Candidate correction

`agent/src/platform/windows.mjs` derives the private `allowPasswordInput` boolean from the runtime's effective Full configuration and adds it after caller arguments. Public tool schemas do not accept this flag. The native helper requires an actual boolean `true` only when the selected control is a password control. Ordinary developer editing retains its existing behavior: the general UI policy does not itself require Full for every text write.

`agent/native/windows/DesktopAgent.cs` permits exact-target password replacement through `ValuePattern.SetValue`, without reading `Current.Value`. Focused Unicode typing rechecks the same focused control identity before dispatch. Password results acknowledge delivery only; they do not claim application verification, submit the form or return password text. Missing/read-only value patterns and uncertain writes use fixed errors. A provider failure after writing is uncertain and triggers no fallback or automatic retry. Existing runtime Stop, privacy, revocation, target and idempotency checks remain in force; protected Windows desktops remain unavailable.

Independent review found that returning the post-write `Window(target)` could copy a password reflected into an app's title into the receipt. Secure acknowledgements now capture app/process/window identity before the write and exclude window-title text. This closes that response path without changing ordinary snapshot behavior. Password snapshots retain masked names, blank automation IDs and excluded values.

## Cloud and receipt handling

No cloud API or public tool-schema change is required. Existing `devices.call` routing already forwards the supported native text arguments. Runtime audits redact `ui.type` and `ui.set_text` text; local idempotency records retain fingerprints rather than plaintext arguments, and these tools do not store their result bodies there. The device worker publishes sanitized results without request arguments.

The cloud queue temporarily persists execution arguments while queued/dispatched. `cloud/connection/schema.sql` clears them on completion, expiry, revocation and reconnect; receipt reads return state/result metadata without arguments. This is not a claim that execution payloads never enter storage. The correction avoids adding password text to success/error results or retained receipts.

## Verification and rollout boundary

The complete local Windows run finished **1,395 tests: 1,232 passed, 7 failed, 156 explicitly skipped**. All 14 new password policy/native/fault/title checks and the existing snapshot recovery check passed. Native DesktopAgent compilation and actual preflight passed. This is not a green complete-suite result: six failures concern newer ProcessHost contracts tested against the preserved installed executor; the installer remote-privacy fixture failed to launch with `WINDOWS_NATIVE_POLICY_BLOCK`. The latter did not reach its retirement assertions and has not been attributed to the password correction.

Rebuilding the checkout-only current ProcessHost succeeded, but Windows Code Integrity event 3077 blocked its actual launch. A four-file rerun consequently finished 16 tests with 6 passed and 10 failed; it does not qualify that executor. The exact installed ProcessHost is restored in the checkout afterward. No security setting was changed. Preserve these results in [qualification evidence](evidence/2026-10-28/password-input/qualification.json), the [complete suite log](evidence/2026-10-28/password-input/windows-agent-suite.log), and the [current-native rerun](evidence/2026-10-28/password-input/windows-current-native-rerun.log).

The intended local repair is a narrow composition based on the **actual installed inventory**, whose f30 source already preserves older native components. It changes only the Windows UI provider, DesktopAgent source/binary and diagnostic provenance/feature records. It preserves ProcessHost, UtilityAgent and all other runtime bytes, permissions, pairing, Stop/privacy and recovery controls. Staging and activation are separate: the staged inventory must pass native password checks and independent review before activation; task replacement keeps the exact previous task XML for verified rollback.

**Installed: false.** This report records a source candidate and local verification work. It claims no production deployment, installed runtime update, real account sign-in or closure of the separate Mesh/browser acceptance work. Source merge and desktop installation remain separate events.
