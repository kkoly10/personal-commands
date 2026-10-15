# PersonalCommandsMacHelper — v0.5

This directory is reserved for the native macOS helper.

## Responsibilities

- enumerate displays/windows
- request/report Screen Recording permission
- capture display/window frames with ScreenCaptureKit
- report frame dimensions and scale factor
- inject approved pointer/keyboard/scroll events using native macOS APIs
- report Accessibility permission state
- expose narrow local IPC only

## Non-responsibilities

The helper does **not**:
- authenticate remote viewers
- decide session mode
- grant AI permissions
- expose a network listener
- store credentials
- talk to cloud services directly

Those decisions remain in the Node agent.

## Interface target

Initial helper commands should include:

```
helper permissions
helper displays
helper windows
helper capture-start <display-id>
helper capture-stop
helper input <json-event>
```

The first implementation may use framed JSON + binary frame records over stdin/stdout. When capture proves reliable, move to a Unix-domain socket if continuous streaming makes child-process IPC insufficient.

## Capture API

Use ScreenCaptureKit.

Do not implement continuous streaming by repeatedly shelling out to `screencapture`.

## Input API

Use normalized protocol events from `../shared/protocol/input-events.schema.json`.

The Node agent must authorize the event before it reaches this helper.
