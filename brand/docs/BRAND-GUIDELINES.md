# Brand guidelines | Personal Commands

**Identity:** The owner-approved second geometric PC monogram. Navy/charcoal P, segmented C, teal command chevron. The symbol is intentionally reconstructed as portable vector artwork, not a screenshot pasted into the app.

## Assets

Primary: `../assets/svg/pc-horizontal.svg` for websites and slide/document headers, `pc-stacked.svg` for brand presentation and splash screens, `pc-mark.svg` for badges, and monochrome/reversed variants for high-contrast applications.

Native Mac and Dock: `../assets/mac/PersonalCommands.icns`, from 1024px dark/light icon masters; no wordmark baked into app icon. Tiny favicon: `pc-favicon.svg` and `../assets/png/pc-compact-16.png` (chevron-only). The full PC glyph should not be forced into 16px.

OpenAI plugin listing: `../assets/plugin/icon-light-512.png` and `icon-dark-512.png`, with separate compact icons in `plugins/personal-commands/assets`. All submitted images must remain square and between 48–4096px. The package alone does not publish a listing.

## Grid and clear-space

Never distort, rotate, emboss or add decorative shadows to the mark itself. Keep at least 15% of mark height as clear-space from unrelated elements. Use square dark or snow backgrounds for icons and avoid background textures in official logo master.

## Tokens and accessibility

Canonical source `../tokens/brand.tokens.json`; generated CSS `../tokens/theme.css`, TypeScript `../tokens/brand.ts`, Swift palette `../tokens/BrandTheme.swift`. Main colors are Navy #0F2D46, Charcoal #323F4A, Teal #138DA7, Cyan #06B6D4, Snow #F8FAFC. Decorative cyan is not body copy on white. Use accessible #087B93 as light-mode link/button hue and bright teal on dark surfaces.

Prefer system fonts (SF Pro, Segoe UI, system sans). The wordmark in SVG uses a local fallback font: for pixel-exact marketing, outline typography in your preferred licensed vector editor before printing.

## Application usage

Show the mark at the top of the owner control panel; keep permission state legible and binary. The macOS Dock should reference the stable `~/Applications/Personal Commands.app` launcher, not a versioned internal release. Keep app-opening separate from human-only Full Control selection.

## Marketing and commercial preparation

The identity is a product-design foundation, not a registered trademark clearance. Before public commercialization, review trademark similarity and validate contrast/legibility on target platforms.
