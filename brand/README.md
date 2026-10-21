# Personal Commands · Brand identity and developer handoff

**Approved design:** the second PC monogram, dark geometric P, curved navy/teal C and teal command chevron. The original approved image is concept art; `src/mark.paths.json` is the canonical editable vector reconstruction of the approved monogram.

## Logo system

| Asset | Use |
| --- | --- |
| `assets/svg/pc-horizontal.svg` | Primary website header and landing page |
| `assets/svg/pc-stacked.svg` | Intro screens, marketing, documents |
| `assets/svg/pc-mark.svg` | Standalone brand mark, large canvases |
| `assets/svg/pc-mark-inverse.svg` | Dark surfaces |
| `assets/svg/pc-mark-monochrome.svg` | One-color printing |
| `assets/svg/pc-favicon.svg` and `assets/png/pc-compact-*.png` | Tiny browser/app icon sizes |
| `assets/png/pc-icon-light-*.png`, `pc-icon-dark-*.png` | Platform/app icons |
| `assets/mac/PersonalCommands.icns` | macOS Dock and Applications icons |

Keep a clear zone around the mark of at least the thickness of the P's vertical stem. Do not stretch, recolor independent segments, rotate, add extraneous gradients or use full wordmarks below comfortable legibility. The command chevron is the minimum-sized brand token.

## Theme and implementation

`tokens/brand.tokens.json` is the canonical design foundation. `tokens/theme.css` contains semantic light/dark CSS variables and `tokens/brand.ts` is the typed JavaScript/TypeScript export. Generated tokens should not be hand-edited. Use `var(--pc-canvas)`, `var(--pc-surface)`, `var(--pc-text)`, `var(--pc-primary)`, `var(--pc-accent)`, `var(--pc-link)`, `var(--pc-border)` and `var(--pc-radius-lg)` in the product UI and future website.

Palette: Navy `#0F2D46`, Charcoal `#323F4A`, Teal `#138DA7`, Bright Teal `#06B6D4`, Accessible Teal for interactive buttons `#087B93`, Background Snow `#F8FAFC` and Night `#0B1B28`. Light/dark semantic values are in the JSON. System font stacks are preferred; do not ship commercial font binaries. Bright teal is decorative on light surfaces; use darker link/action colors to meet text contrast.

## Reproduce and verify

Run `python3 brand/scripts/generate_assets.py` from the repository root, then `python3 brand/scripts/verify_assets.py`. Then run `node plugins/personal-commands/copy-assets.mjs` and `node plugins/personal-commands/validate.mjs`. Changes to design source must regenerate SVG, PNG, ICNS, manifest and theme outputs together.

## Mac application

`agent/scripts/build-local-control.mjs` now embeds the canonical ICNS and wordmark mark into the existing signed control window; `agent/native/PersonalControlPanel.swift` displays them. A separate stable `Personal Commands.app` branded launcher in `~/Applications` makes the app Dock-pinnable independent of versioned internal releases. It delegates to the actual authenticated, versioned installed control app and never approves Full Control by itself.

The versioned updater must preserve the owner's existing Full/Restricted selection during a branding-only upgrade. Reject unexpected elevation, downgrade or mismatched release identity. The old release stays available for rollback. The static website preview is in `preview/index.html` and is not deployed.

## OpenAI plugin directory

Draft assets and metadata are under `../plugins/personal-commands/`. Their ZIP is prepared for publication review, but a repository file alone does not update an OpenAI directory listing. Existing connection details, publisher identity and required legal URLs must be verified before submission. Do not create a public endpoint exposing a private Mac agent merely to publish a logo.

**Marketplace publication:** Local plugin package is ready, but the OpenAI dashboard requires a verified developer identity before it allows upload. Repository assets and a draft ZIP are not the same as an updated directory listing.

**Private delivery correction, October 20:** The existing private plugin can be updated independently of the public publishing flow and is now version 1.0.3, named Personal Commands. Its server-downloaded package contains the approved assets. The private web page still renders a default star placeholder; visible custom-logo acceptance remains open. Public installation/listing work is deferred by the owner until capability parity is demonstrated. See [private branding and parity evidence](../docs/PRIVATE-BRANDING-AND-PARITY-2026-10-20.md).
