# Full Laptop Control Model

## Goal

The agent should continue working as the owner's projects, applications, and workflows grow. It must not require every future repository to be pre-registered.

## Scope modes

### home

`ACCESS_SCOPE=home`

All normal user-owned files under the macOS home folder are available to filesystem tools, subject to macOS permissions. This includes current and future repositories, Downloads, Desktop, Documents, local app data that macOS exposes, and new projects created later.

### custom

`ACCESS_SCOPE=custom`

Use only explicitly listed `ALLOWED_ROOTS`. This is the most restrictive mode.

### full_disk

`ACCESS_SCOPE=full_disk`

The filesystem policy root becomes `/`. This does not defeat Unix permissions or macOS TCC. Full Disk Access may still be necessary.

## External drives

Extra `ALLOWED_ROOTS` are additive in `home` or `full_disk` scope, so external drives can be added without redesigning the agent.

## Terminal semantics

Raw terminal execution is intentionally treated as host-level code execution. Filesystem path policy is not claimed to sandbox arbitrary shell programs. The safety boundary for terminal commands is the local policy layer plus macOS account permissions.

## App control strategy

Prefer, in order:

1. Native/semantic APIs and dedicated tools.
2. macOS Accessibility element targeting.
3. Keyboard/menu automation.
4. Coordinates only as a fallback.
5. Generic AppleScript only as a last resort.

That ordering is more reliable than treating the laptop as only a pixel grid.
