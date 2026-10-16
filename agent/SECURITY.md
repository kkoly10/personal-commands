# Security / Safety Model — Personal v0.4

> **2026-10-15 evidence update:** See [foundation review](../docs/FOUNDATIONAL-QUALITY-REVIEW-2026-10-15.md) and [roadmap status](../docs/ROADMAP-STATUS.json). Current source has unresolved privacy lifecycle, output, classification and recovery defects. Build hashes establish consistency, not publisher identity. No new installed or commercial security guarantee is made.

This project is designed for one trusted owner and deliberately avoids most multi-tenant/SaaS security infrastructure. It still keeps a compact safety kernel because bugs, prompt injection, stale operations, untrusted downloads, and accidental destructive commands can affect a single-user computer too.

## Boundaries kept in the personal edition

- Loopback-only MCP server with Host/Origin checks and Keychain-backed Bearer authentication on the installed Mac.
- Local kill switch.
- Protected internal state directory.
- Idempotency reservations for side effects.
- Redacted local audit log.
- Whole-home/full-disk filesystem scope is explicit.
- Raw shell is treated as host authority, not a sandbox.
- Semantic UI operations verify intended app/window where applicable.
- CAPTCHA/human verification is detected and handed to the human, not automated.
- Browser Keychain filling requires origin verification.
- Direct downloads default to HTTPS and receive quarantine metadata.
- Download/app installation are separate operations; downloading never auto-runs the file.
- App installation checks code signature and Gatekeeper unless the owner deliberately enables unsigned apps.
- App updates and installations are distinct Full-mode actions.
- Mail sending is distinct from drafting and separately configurable.
- Catastrophic shell patterns remain disabled by default.

## Deferred unless this becomes a public product

OAuth account infrastructure, multi-user RBAC, organization tenancy, billing, public enrollment, fleet management, SaaS audit exports, enterprise policy administration, and strong multi-tenant isolation remain deferred.

## Important limitation

`ENABLE_HOST_SHELL=true` means the model can execute ordinary commands with the same OS permissions as the user running the agent. `ALLOWED_ROOTS` constrains semantic filesystem tools; it does not sandbox arbitrary host processes.

The native Swift credential broker now enforces secure-field, full-origin, app/window/focus checks and avoids the clipboard. It does not sandbox the other tools. Even in Developer mode, allowlisted general-purpose interpreters (`node`, Python), npm scripts, and local Git hooks run as the owner and can access files outside the semantic filesystem scope, contact the network, or access Keychain. Command-pattern checks are an accident guard, not a security boundary. The authenticated client and every host-execution request must be trusted and authorized. Browser/email/file content remains untrusted data and must never supply that authorization.

The kill switch prevents new privileged side effects and terminates tracked process groups/downloads. It cannot undo completed actions or revoke code already running outside tracked sessions. All UI actions have a residual in-app race after the last context check; native keyboard events are bound to the verified PID to avoid spilling into another app.

The MCP Bearer token is available to the same local account through Keychain. It protects against unauthenticated local/browser requests, not a malicious process already running as the owner. Generic AppleScript, coordinate clicks, unsigned installs, external calls/email, and Git push remain disabled in the normal installation. Homebrew handles its own updates; rollback testing covers direct app-bundle replacement, not automatic Homebrew package downgrades.

For a public/commercial edition, host execution and credential access need OS isolation and per-operation authorization beyond the trusted-owner model.

See `docs/ADVERSARIAL-REVIEW-v0.4.md` for the latest implementation review.
