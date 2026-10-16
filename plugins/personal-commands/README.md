# Personal Commands — OpenAI Plugin branding package

This folder contains the branding and local-workflow package draft. It is NOT evidence that a published Personal Commands directory listing has been updated.

- `plugin.json`: Portable metadata, brand palette and light/dark icon references.
- `assets/logo.png` / `assets/logo-dark.png`: 512×512 directory icons.
- `assets/composer-icon.png` / `assets/composer-icon-dark.png`: 256×256 composer icons.
- `skills/desktop/SKILL.md`: Guidance for an already-connected Personal Commands agent.

The OpenAI Platform account currently showed the Upload new or existing plugin submission page, not a visible existing Personal Commands published package. Directory updates require a new ZIP uploaded to the existing plugin, completed checks/review and publishing after approval.

This package deliberately has no invented MCP server URL. The current Mac agent uses a private authenticated connection; it must not be exposed through a fabricated public endpoint. Desktop-only MCP submissions require appropriate eligibility. The `requires_local_executor` field does not by itself register or connect an MCP app.

Before public submission, confirm the existing publication or verified developer identity, usable product/support/privacy/terms URLs, a supported MCP connection, review test account, and publisher approval. These are not yet verified. Do not claim public publication from committed assets alone.

Reference: https://developers.openai.com/plugins/deploy/submission

Regenerate icon files using `python3 brand/scripts/generate_assets.py` then `node plugins/personal-commands/copy-assets.mjs`. Do not edit the copies by hand.

## Current OpenAI directory publishing gate (verified October 16, 2026)

The connected browser reached `https://platform.openai.com/plugins` in the selected **Personal Organization**. Clicking **Upload new or existing plugin** returned: **"You need a verified developer identity before you can create or upload a plugin."** No ZIP was uploaded and no public listing was changed. This account-side verification requires the owner. After verification, select the *existing* Personal Commands plugin if present and upload this updated complete ZIP; if no matching listing exists, it is a new draft/submission and must not be falsely called an update. Publishing requires the platform's own checks/review.

Artwork, manifest, and skill content are prepared and locally validated. Do not include private Mac authentication or tunnel tokens in the package.
