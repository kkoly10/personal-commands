# Personal Commands — existing private plugin branding update

Date: 2026-10-16

## Corrected inventory

The user's installed and working ChatGPT plugin is **Personal Commands Mac**. It is marked **Your cloud plugin** with **DEVELOPMENT** review status, connected October 14, 2026, version 1.0.0. The plugin details live under `chatgpt.com/plugins/plugin_asdk_app_6ad027bc797481919be6c462bdc937bf`; its Settings entry exposes **Edit** and **Refresh tools**. The existing connected MCP app is `asdk_app_6ad027bc797481919be6c462bdc937bf`.

This is **not a new plugin submission**. The OpenAI Platform Plugins page's developer-identity prompt applies to its public upload/submission workflow; it was inappropriate to infer that the user's existing private development plugin cannot be edited without that verification.

## Original package and update

Downloaded the baseline through **Personal Commands Mac → More actions → Download plugin ZIP**. It contains precisely:
- `.app.json` (maps `dev-6ad027bc797481919be6c462bdc937bf` to the existing `asdk_app_...` record);
- `.codex-plugin/plugin.json` (package version 1.0.0, current description and interface).

The owner-approved monogram update was built **against this original package**, not against the separate draft package. Files under `plugins/personal-commands/registered/` retain the exact `.app.json` bytes and package name, increment version to **1.0.1**, add logo and composer icons in light/dark variants, and apply navy/teal branding. No MCP endpoint, authentication, tools or external resource target was added or modified.

Created `plugins/personal-commands/registered/dist/personal-commands-mac-1.0.1.zip`. Verified six ZIP members, current app ID mapping, 512px listing logos, 256px composer icons, icon SHA equivalence to the approved canonical brand, absence of secrets, and absence of a new MCP configuration. SHA-256: `f60571234dda5fd21d8da07511ee5d1e58219dd115d6caff876bd01e8f31c300`.

A copy for the Mac file-picker upload is in `~/Downloads/PersonalCommandsMac-ExistingPlugin-v1.0.1.zip`.

## Publisher UI status

The actual plugin detail menu provides **Upload new version**. The browser upload modal opened successfully, and macOS presented the native file-selection dialog. The connected native Accessibility tools could focus and set the dialog's search field, and navigate the Downloads sidebar, but could not uniquely select the intended ZIP: file-name cells expose `AXValue` without unique `AXTitle`, and the coordinate-click tool is locally disabled. No alternate tool or interpreter was used to bypass that restriction.

**The upload is not completed or verified yet.** The browser file picker was left open pointing at Downloads, with the intended ZIP among the most recent files. One local human file selection (or a future supported semantic file-selection capability) is needed. After selection, inspect the validation result, version and icon, ensure the original plugin technical ID and app mapping are unchanged, and confirm `system.health` still works.

## Remaining independently tracked issues

- Private v1.0.1 plugin update: **ZIP READY, FILE SELECTION PENDING**.
- Existing private MCP tools: **still connected, unchanged**.
- Public directory review: **not requested; a separate process**.
- GitHub branding branch push: previously returned `EXTERNAL_TARGET_UNVERIFIED` through the Mac Git tool; do not bypass that standing target rule.
- Native file picker semantic selection: record as a product automation gap for personal full-stack benchmarking; not grounds to disable macOS privacy or coordinate protections.

## Correct next action

In the open macOS file picker for **Personal Commands Mac → Upload new version**, choose the file named `PersonalCommandsMac-ExistingPlugin-v1.0.1.zip` in Downloads, then click **Open**. Do **not** choose the older `plugin.zip` (615 bytes) or the draft ZIP from `plugins/personal-commands/dist/`.

After the upload completes, run read-only plugin detail and connected agent health checks, then document the final version and image publication state. There should be no new private plugin, changed connection or repeated owner activation.

## Continuation verification (October 16, same project)

The current Personal Commands Mac agent returned `system.health.ok=true` with Full Control and `local_user_consent`, the unchanged installed release `ef0dd3dc7d813a257c3edab2be5eaab1a12ea798`, and 101 live MCP tool definitions. The registered-package verifier passed again: 1.0.1, six ZIP entries, four approved PNGs, no added MCP configuration, and a byte-for-byte-identical original `.app.json` binding (ZIP SHA-256 `f60571234dda5fd21d8da07511ee5d1e58219dd115d6caff876bd01e8f31c300`).

**Publication still pending.** Chrome and Safari navigation/Accessibility attempts now return `WINDOW_MISSING`, `BROWSER_COMMAND_FAILED`, or Apple Events `-1712`; a normal Chrome quit also timed out. No forced termination, alternative file-picker automation, or duplicate plugin creation was attempted. The plugin upload/version/icon after publication therefore **cannot be claimed**. The last confirmed ChatGPT version remains 1.0.0. A local disk pressure issue was relieved by deleting only regenerable `~/Library/Caches/node-gyp` headers (~127 MB), leaving about 2 GB available, with no source, Mac app, tunnel, or Full Control changes.

**GitHub target verification remains required.** The authoritative policy source `agent/src/authorization/target-registry.mjs` requires an exact owner-managed `trustedTargets` binding between Git origin, canonical worktree, and remote branch. An untrusted model argument or generic approval cannot create that identity. The previously rejected `git.push` was **not rerouted** through raw Git, browser, or an alternate connector. The `registered/` directory is intentionally Git-ignored because it contains account-bound ZIPs and app bindings; keep that exclusion, while committing approved canonical brand assets and safe documentation.

Latest read-only verification and blockers: `docs/evidence/2026-10-16/branding-continuation-validation.json`.

Read-only ChatGPT permission lookup by **Personal Commands Mac** (not the technical app ID) found the installed app-specific permission override **Allow all actions**, atop the default **Allow low-risk actions**. This override is high-trust and was **not changed**. The generic permission manager did not resolve the technical ID, so the name-based success and live Mac tool calls are the meaningful connection checks; neither verifies the new ZIP was accepted.
