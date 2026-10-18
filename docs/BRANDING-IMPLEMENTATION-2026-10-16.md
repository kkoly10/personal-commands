# Personal Commands — Brand rollout and design-system checkpoint

Date: October 16, 2026

## Approved visual direction

The owner approved the **second Personal Commands PC monogram**: geometric rounded P and C, a command chevron inside P, dark navy/charcoal and teal. The logo has now been interpreted into a reproducible editable SVG source and platform assets. Do not substitute the other generated logo options. Image-generated typography is reference art only; real product wordmarks use system font stacks.

Canonical sources:

- `brand/src/mark.paths.json` — editable PC vector paths.
- `brand/tokens/brand.tokens.json` — palette, accessible semantic light/dark colors, typography, spacing, radii, shadows and motion.
- `brand/scripts/generate_assets.py` — deterministic local generator, including a native ICNS container without Xcode or a third-party converter.
- `brand/scripts/verify_assets.py` — digest, SVG/XML, PNG dimensions, ICNS structure, light/dark contrast checks.
- `brand/generated-manifest.json` — SHA-256 and byte-size inventory.

Deliverables include horizontal and stacked lockups, standalone marks, light/dark and monochrome variants, favicon chevron, PNGs at seven sizes, Mac `.icns`, `brand/tokens/theme.css`, and typed `brand/tokens/brand.ts`. The future website and PWA should import the same semantic tokens; neither is newly deployed by this brand milestone.

Primary palette: navy `#0F2D46`, charcoal `#323F4A`, teal `#138DA7`, bright teal `#06B6D4`, accessible action/link teal `#087B93`, snow `#F8FAFC`, dark canvas `#0B1B28`.

## Mac app and Dock design

The Mac control panel has a branded header mark, professional text hierarchy, and an embedded Mac bundle icon. `agent/scripts/build-local-control.mjs` signs the app locally without special Apple development certificates and hashes the bundled icon/mark.

The stable **Personal Commands.app** launcher can live in `~/Applications` and can be pinned to the Dock. It locates the current versioned release through its LaunchAgent, instead of requiring a version-specific Desktop symlink. It does not request or grant Full Control. The old installed control app and the user's Full/Restricted preference must remain intact across branding updates.

The versioned release check verifies current active Full via actual `local_user_consent` before restarting. It refuses a branding update that unexpectedly downgrades or upgrades the current user's selection, and keeps the prior release available for rollback.

## ChatGPT/OpenAI plugin metadata

A draft package exists in `plugins/personal-commands`, including:
- `plugin.json` with Personal Commands name, descriptions, four light/dark logo/composer icon assets and navy brand color.
- Workflow skills describing the already-connected desktop agent; no fabricated public MCP endpoint or credential tokens.
- Versioned ZIP in `plugins/personal-commands/dist` for future upload and review.
- `.agents/plugins/marketplace.json` for local marketplace development, not an OpenAI global publication.

OpenAI Platform currently presents **Complete identity verification**, stating that developer identity must be verified before creating or uploading a plugin. The Plugins page showed **Upload new or existing plugin**, not a verified existing public listing. Therefore **the OpenAI directory is not yet updated**. Identity verification and any subsequent publisher review must be completed through official account controls. Connecting this package to the currently private Mac MCP tunnel also requires a valid approved deployment design; it must not silently expose the Mac publicly.

## Tests and acceptance

Before installation: canonical asset validator passes with readable SVG, correctly-sized PNG, ICNS content and WCAG 4.5:1+ for selected foreground/background pairs. `node plugins/personal-commands/validate.mjs` passes and the ZIP contains all required icons and skills. Both branded native Mac apps compile and sign. The full source test suite passes **300/300** with no skip/failure. Module and roadmap integrity checks pass.

Installed acceptance requires: verified current release SHA; user's existing Full mode retained; new Dock launcher installed under `~/Applications`; branded control window opens from ChatGPT; bundle icon and BrandMark visibly render; no permissions silently change. Public listing acceptance remains blocked until identity verification and publication; don't conflate local assets with public distribution.

## Product constraints

Preserve personal-first utility. This visual milestone does not add enterprise authorization, subscription onboarding, unnecessary approval prompts, a commercial cloud or a website build. Continue feature roadmap and original full-stack benchmarks once asset rollout is verified. The logo system is shared groundwork for commercial growth, not a reason to delay personal capabilities.

## Live installation result

On October 16, the Mac switched to versioned release `ef0dd3d` and passed three authenticated health confirmations. The owner-selected **Full Control remained active** (authorization basis `local_user_consent`). The branded native control window opened from the new stable `~/Applications/Personal Commands.app`, which is Dock-pinnable across versioned updates. Accessibility confirmed its image and **Full Control is enabled** status. Existing release/rollback state was preserved. No cloud deployment or email was sent.

The Mac/GitHub push was attempted through Personal Commands and rejected with `EXTERNAL_TARGET_UNVERIFIED`. We did not bypass that denial. The branch and branding are committed locally, **not confirmed on GitHub**. The separate public OpenAI Platform submission path requested developer verification; the existing connected private DEVELOPMENT plugin has its own in-place **Upload new version** workflow, which remains pending. The validated ZIP and light/dark icons are ready locally. See [live verification evidence](evidence/2026-10-16/branding-live-verification.json).

## Corrected private-plugin record (after inspecting ChatGPT Settings)

We located the **already installed private DEVELOPMENT plugin** named **Personal Commands Mac** with technical ID `plugin_asdk_app_6ad027bc797481919be6c462bdc937bf` and connected app `asdk_app_6ad027bc797481919be6c462bdc937bf`. Its own detail page has **Download plugin ZIP** and **Upload new version**. We downloaded the exact original 1.0.0 ZIP, kept its app mapping byte-identical, and built a **1.0.1 in-place branding update** with the owner-approved PC light/dark logos and navy/teal theme. Validation passes. The update file is under `plugins/personal-commands/registered/dist/`, and a copy is in Mac Downloads for the open native file chooser.

**Important correction:** This is an already-connected private development plugin. OpenAI Platform's developer identity verification prompt was for the separate public submission flow, not a reason to create another plugin. We must **not** upload the earlier standalone draft ZIP in `plugins/personal-commands/dist/` over the active integration; it lacks the `.app.json` connection mapping. The correct existing-plugin update has been started but **not uploaded** because the Mac file picker could not uniquely select the ZIP through allowed semantic controls. Exact supporting evidence: `docs/evidence/2026-10-16/existing-private-plugin-update-pending.json`.
