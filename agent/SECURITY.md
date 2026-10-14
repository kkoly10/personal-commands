# Security / Safety Model — Personal v0.4

This project is designed for one trusted owner and deliberately avoids most multi-tenant/SaaS security infrastructure. It still keeps a compact safety kernel because bugs, prompt injection, stale operations, untrusted downloads, and accidental destructive commands can affect a single-user computer too.

## Boundaries kept in the personal edition

- Loopback-only MCP server by default.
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

For a future public/commercial edition, host commands should move into an OS-level sandbox/VM/container and credentials should use a native Swift broker with stronger secure-field semantics.

See `docs/ADVERSARIAL-REVIEW-v0.4.md` for the latest implementation review.
