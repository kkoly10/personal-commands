# Personal Commands — Brand & Domain Strategy

## Brand name

Working product name: **Personal Commands**.

Before commercialization:
- run formal trademark clearance;
- check app-store naming conflicts;
- check major social handles;
- check domain availability at an accredited registrar.

Search-engine absence is not proof a domain is available.

## Domain decision — locked for current product development

**Canonical domain: personalcommands.com**

The user confirmed on 2026-10-14 that `personalcommands.com` is available at the registrar. Use the .com as the canonical company/product domain for all current architecture, docs, and future cloud naming unless trademark clearance later forces a brand change.

Suggested structure:
- `personalcommands.com` — marketing
- `app.personalcommands.com` — web/PWA dashboard and viewer
- `relay.personalcommands.com` — signaling API
- `turn.personalcommands.com` — TURN service
- `mcp.personalcommands.com` — remote MCP endpoint
- `status.personalcommands.com` — status page
- `docs.personalcommands.com` — documentation

### Defensive / product domain
**personalcommands.app**

If affordable and available, register it too. The current registrar screenshot also showed it as available; use it as a defensive/redirect or product-entry domain rather than the canonical brand.

Possible uses:
- redirect to the main .com;
- deep-link/app landing domain;
- future PWA/product-specific entry point.

Do not split brand identity across two primary domains.

## If .com is unavailable

Using **personalcommands.app** as the canonical domain is credible for a software product.

Suggested structure:
- `personalcommands.app` — marketing/product
- `web.personalcommands.app` or `app.personalcommands.app` — PWA
- `relay.personalcommands.app`
- `mcp.personalcommands.app`

The .app namespace requires HTTPS, which aligns with this product's security requirements.

## Typo domain

Do not intentionally brand as **personalcimmands.com**.

If that spelling was a typo in discussion, ignore it.

If the typo domain is inexpensive later, it can be defensively registered and redirected, but never used as the primary brand.

## Naming risk

"Personal Commands" is descriptive enough that:
- search results contain unrelated "personal commands" features and documentation;
- naming distinctiveness may be weaker than a coined brand;
- trademark protection may be narrower or harder than with a unique invented name.

Therefore keep **Personal Commands** for the current private project, but before a major commercial launch compare it against a short distinctive brand that can own search, trademark and app-store identity.

## Brand decision gate

Do not spend heavily on branding until:
1. founder uses v1 repeatedly;
2. human remote + AI handoff proves differentiated;
3. trademark/domain clearance is completed;
4. a paid pilot validates the concept.

## Approved brand tokens for website and PWA

The owner-approved second PC monogram and light/dark design-system tokens are maintained in brand/. The canonical website theme source is brand/tokens/brand.tokens.json, exported as brand/tokens/theme.css and brand/tokens/brand.ts. Use brand/assets/svg/ for lockups and brand/assets/png/ for app and favicon icons. The Mac app is branded and verified in installed release ef0dd3d; public OpenAI directory branding still requires developer identity verification. See docs/BRANDING-IMPLEMENTATION-2026-10-16.md.
