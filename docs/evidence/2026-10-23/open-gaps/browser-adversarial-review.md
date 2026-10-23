# Visible Windows browser correction

Reviewed source: 163c9099f94ce7456b7438fe0e06a5840f073bd5.

The actual installed visible-browser form typed correctly but produced no HTTP submission. Its uncertain receipt was reconciled without replaying the action. Cold visible source sessions reproduced this. Headless sessions and a diagnostic DOM click worked; DOM click is not the implemented repair. Bring-to-front, explicit buttons, pointer movement, tap gesture, windowsHide:false, layout reads, and active lifecycle state alone failed. A screenshot could mask the failure by forcing rendering.

Controlled cases (render-controlled-diagnostic.json): cold/layout/lifecycle-active/disable-renderer-backgrounding each produced zero writes; per-page focus emulation and disable-backgrounding-occluded-windows each produced exactly one trusted submission. Screenshot barrier also worked. Chromium documents occluded Windows pages stopping rendering, and its protocol documents per-page focus emulation. This establishes the tested inactive/occluded-widget condition, not every possible cause of input failure.

Minimal correction: on binding a visible Windows managed page, use Emulation.setFocusEmulationEnabled(enabled:true). This also applies on explicit recovery of the existing verified browser. Existing OS windows and profiles are untouched. No screenshot dependency, JS click fallback, native-focus takeover, input retry, ownership/epoch change or permission change. Headless and other-platform behavior is unchanged. An unsupported protocol command fails opening/recovery rather than falsely claiming completion.

Design challenge: activity emulation affects the owned page's visibility/focus semantics. It is not authorization, does not imply OS foreground focus, and must never substitute for independent outcome readback. The existing guards still enforce owner, human control, source observation, document generation and operation identity. Browser JavaScript can remain active as it normally does for a remote viewer; no claim is made that this grants control of an arbitrary native app. All scopes remain unchanged.

Actual-code/test review: activation occurs after attachment to the exact selected page, before navigation/action, and within both fresh/recovered binding. No global browser security flag was added. New real HTTP-form tests deliberately avoid screenshots and DOM clicks; assert Unicode payload plus nonce from actual server/file readback, trusted click telemetry, single-effect replay, wrong-final-text unknown outcome, unrelated owner refusal, explicit human handback and same-PID/page reconnection. Every fixture closes the owned browser/server and confirms directory removal.

Original Windows regression: 0 passed, 4 failed. Corrected Windows: 4 passed, 0 failed. Mac unchanged-source positive control: 4 passed, 0 failed. Full suites and actual installed acceptance are separate subsequent checks.

Primary research:
- https://chromium.googlesource.com/chromium/src/+/refs/heads/main/docs/windows_native_window_occlusion_tracking.md
- https://chromedevtools.github.io/devtools-protocol/tot/Emulation/#method-setFocusEmulationEnabled
- https://chromedevtools.github.io/devtools-protocol/tot/Input/
