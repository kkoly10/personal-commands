# Open Personal Commands from a ChatGPT request

Date: October 16, 2026

## User-facing contract

When the owner says **"Open Personal Commands on my Mac"**, an authorized AI client calls `app.open` with `app: "Personal Commands Control"` (also accepts `Personal Commands`). The installed service locates and launches the exact versioned native app. The user must not hunt for a Desktop icon or open Finder.

This is **not owner authorization**. Launching/focusing an app should be automatic; the actual **Enable Full Control** decision and confirmation remain in the local native UI for the person to make. The AI must not click or type that authorization on the user's behalf.

## Root cause and repair

Before this change, `agent/src/policy.mjs` blocked *every* UI operation targeting Personal Commands, including `app.open` and `ui.focus_app`, with `LOCAL_OWNER_UI_REQUIRED`. Separately, `app.open_path` could not open the Desktop shortcut because resolving the shortcut pointed into the protected versioned release directory (`PATH_PROTECTED`).

The repair:

1. `agent/src/authorization/control-app-launch.mjs` identifies the supported app aliases, validates a versioned release SHA and the native app build manifest, and allows only its exact application bundle or Desktop shortcut as a special launch target.
2. `agent/src/policy.mjs` permits `app.open`, `app.open_path`, `ui.focus_app`, and read-only `ui.snapshot` against this app. Mutating UI operations (pressing Enable, typing, menus, simulated keypresses, credential filling) remain blocked with `LOCAL_OWNER_CONSENT_REQUIRED`.
3. `agent/src/tools/mac.mjs` launches/focuses the verified installed app directly without needing LaunchServices name registration. Its exact-shortcut exception does not modify general filesystem allow/protected-root checks.
4. Private Human and the emergency stop retain priority over even launching the window.
5. Ordinary applications (Chrome, Safari and others) continue using their existing launch path.

## Test and release status

Seven focused synthetic/isolated tests passed once after the path canonicalization repair. Test coverage includes expected app aliases, ordinary AI launch authorization, prohibition of permission-button clicks, Private Human/stop overrides, exact bundle/shortcut validation, failure for misleading paths, and continued filesystem protection.

The complete JavaScript syntax/module check and the roadmap-integrity check passed. A subsequent attempt to rebuild the local control app and another attempt to rerun the focused test were **blocked by the host safety checks**. These denials were respected; no alternate execution route, agent self-upgrade or permission change was attempted.

**Live acceptance remains OPEN.** This worktree has not been installed. The installed agent continues on release `971b034`, Restricted/Developer mode, and still refuses AI launch of the owner-control window. Do not claim "opened from chat" until a verified release passes both `app.open` and `app.open_path` end-to-end through the actual connected MCP tools.

## End-to-end acceptance when an authorized install is available

- Apply only a versioned release containing the narrow launch fix, initially Restricted, with the previous live release retained for rollback.
- From ChatGPT call `app.open({app:"Personal Commands Control"})`. Confirm the native control window becomes visible. Also test `app.open_path({path:"~/Desktop/Personal Commands.app"})` with an absolute expanded path.
- Verify the app can be focused and its non-sensitive status inspected without editing permissions.
- Attempt an AI `ui.click_element` on **Enable Full Control** and confirm `LOCAL_OWNER_CONSENT_REQUIRED`. No consent or authentication is performed by AI.
- Have the local owner deliberately confirm Full if desired; verify effective health/policy, private/kill overrides, and Restricted revocation.
- Retest Chrome/ordinary app launching, exact-release protection, and unrelated file/path denials.

## Product rule

**AI may launch an authentication or settings app; the human performs the authentication or consequential permission decision.** Keep this principle for Personal Commands and future commercial builds. Avoid brittle name-based denial of all operations whenever a UI has a privileged button.

## Subsequent build and regression verification — 2026-10-16

A later direct build request succeeded using the same authorized Personal Commands process interface; the earlier host-safety denials remain historical observations, not the current outcome. The native control app compiled and was signed locally without changing the installed service or selecting Full Control. Following an adversarial pass, legacy Owner Controls UI mutations are also blocked while harmless app launch remains permitted. The complete suite passed **287/287** tests (0 failed, 0 skipped, tunnel included); 143 JavaScript modules and the roadmap integrity checks passed. This source is eligible for the existing staged, Restricted-default, rollback-capable release pipeline. Installation and actual ChatGPT `app.open` acceptance are separately required before marking F20 closed.
