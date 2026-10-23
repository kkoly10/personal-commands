# Human Remote Viewer — v0.5

October 22 browser implementation: the canonical [browser viewer](../agent/src/browser/viewer.html) and [client](../agent/src/browser/browser-client.mjs) ship inside agent/src so private installers retain their assets. Run the isolated local development host with `node agent/scripts/browser-dev.mjs --url http://your-owned-app`. Real local Chromium interaction and the existing authenticated human routes are separately tested; this does not qualify in-chat networking, phone input or the whole-desktop requirements below. See [implementation review](../docs/BROWSER-IMPLEMENTATION-REVIEW-2026-10-22.md).

The first client is a responsive browser application. PWA installation comes after LAN usability is proven.

## Primary screen

- current device
- selected display
- connection quality
- explicit session/privacy mode
- live remote desktop
- take control / release control
- disconnect
- emergency stop

## Input requirements

Support:
- pointer movement
- left/right click
- click-and-drag
- wheel/trackpad-style scroll
- keyboard key down/up
- Command/Control/Option/Shift modifiers
- text composition
- viewport resize without coordinate drift

Touch:
- tap -> click
- drag -> pointer drag
- two-finger scroll where browser permits
- optional mobile toolbar for Escape, Tab, Command, Option, arrows

## Rendering

Viewer code consumes a transport abstraction.

Transport v0.5A may be framed JPEG/WebSocket for rapid LAN validation.

WebRTC is the target transport before commercial cloud rollout.

Do not put session/policy logic in the renderer.

## Privacy UX

The viewer must visibly display:
- PRIVATE — AI blocked
- HUMAN CONTROLLING
- AI CONTROLLING
- HUMAN + AI

Private mode cannot be only a cosmetic toggle. The viewer requests the transition; the Mac agent enforces it.

## PWA decision

After LAN + cellular/Tailscale testing:
- add installable manifest/service worker;
- test iPhone Safari keyboard, clipboard, reconnection, app-switch/background behavior;
- build a native iOS viewer only if browser limitations materially harm real use.


## Transport and credential rules

The viewer must refuse an unencrypted remote-control transport.

Do not put session credentials in localStorage.

Validate session expiration and surface reconnect as a new authorization decision when the existing session is no longer valid.

## Input cleanup

The viewer tracks pressed keys/buttons and sends releases during normal disconnect. The agent/helper must also enforce cleanup because browser unload events are not reliable.

## Display mapping

The viewer sends normalized coordinates relative to the rendered selected display. Letterboxing/cropping must be accounted for before normalization so clicks do not drift when the browser is resized.
