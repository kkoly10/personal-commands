# Architecture — Personal v0.3

## Design goal

One trusted owner should be able to let an AI work across the Mac as the owner's projects and workflows grow, without maintaining a static repository allowlist.

## Runtime layers

1. **MCP transport** — loopback HTTP or stdio.
2. **AgentRuntime** — registry → local authorization → idempotency reservation → execution → redacted audit.
3. **Access scope** — `home`, `custom`, or `full_disk` for direct filesystem tools.
4. **Policy kernel** — mode/capability switches, catastrophic-command checks, target verification, FaceTime gates, CAPTCHA handoff guard.
5. **Semantic tools** — filesystem, git, processes, browser metadata, app and FaceTime actions.
6. **Terminal engine** — one-shot raw zsh, persistent interactive zsh, optional visible Terminal.app execution.
7. **macOS adapter** — Screen Capture, Accessibility/System Events, menus, keyboard, clipboard, app open/quit.
8. **Fallback automation** — coordinates and optional generic AppleScript when semantic control is insufficient.

## Action hierarchy

```text
native / semantic tool
    > structured process or terminal command
        > Accessibility element
            > menu / keyboard
                > coordinate click
                    > generic AppleScript fallback
```

Desktop control is not designed as a mouse-only bot. It should use the highest-level reliable interface available and fall back progressively.

## Full-laptop scope

`ACCESS_SCOPE=home` makes future projects automatically available because new repositories under the home directory require no config change.

`ACCESS_SCOPE=full_disk` makes `/` the direct filesystem root. macOS Unix permissions and TCC/Full Disk Access still apply.

The local state directory remains protected from ordinary filesystem tools even when its parent is within scope.

## Terminal is intentionally powerful

Raw terminal execution is genuine execution as the logged-in macOS user. The filesystem scope is not claimed to sandbox Node/Python/zsh programs. This is acceptable for the private personal build and is explicitly documented rather than hidden behind a misleading allowlist.

## Human-verification state machine

```text
NORMAL BROWSER AUTOMATION
          |
          v
verification_status detects challenge
          |
          v
HUMAN_REQUIRED guard
  browser/UI side effects paused
          |
   owner completes challenge
          |
          v
verification_status detects clear
          |
          v
NORMAL BROWSER AUTOMATION
```

The agent continues around verification challenges but does not solve them.

## FaceTime flow

```text
explicit user request
   -> prepare_call(target)
   -> macOS FaceTime confirmation UI
   -> confirm_call(target) verifies target in Accessibility state
   -> call
```

Incoming calls can be inspected, answered, declined, or ended when full mode and the FaceTime capability are enabled.

## Idempotency lifecycle

For side-effect calls containing `operationId`:

```text
none -> RESERVED -> COMPLETED
                 \-> FAILED_OR_UNCERTAIN
```

Reservation occurs before execution. An uncertain operation ID is never automatically retried.
