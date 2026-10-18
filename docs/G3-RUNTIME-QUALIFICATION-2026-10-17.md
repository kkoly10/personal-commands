# G3 runtime qualification — October 17, 2026

Owner requested completion of G3. G2 remains deferred. Existing installed shared-Git-metadata acceptance is reused; no business deployment or production data changes are in scope.

Implementation plan: bind authenticated transports to runtime principals, retain ownership through managed process groups, isolate per-client operation IDs, add metadata-only durable checkpoints and deliberate safe resume, and expose deterministic human routines through the protected local Control application. Reuse the existing policy, privacy and emergency-stop authority.

Acceptance must distinguish isolated automated checks, actual installed MCP checks, actual Claude/ChatGPT sessions, and physical human actions. Loopback identity labels are not actual provider acceptance. Unknown external effects must never automatically repeat. Same-account arbitrary host code remains within the existing Trusted Host disclosure; this is not a hostile-owner sandbox.

Status: implementation in progress; actual provider and human acceptance pending.
