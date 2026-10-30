# Mesh recovery: incomplete discovery must not authorize an effect

An adversarial review found that the dynamic discovery path accepted one valid HMAC device response even when another online Mesh node could not be checked. One positive response does not establish uniqueness if an inconclusive candidate might contain the same pairing.

The cloud transport now checks authenticated duplicates first, then rejects any inconclusive online candidate with `MESH_DISCOVERY_UNAVAILABLE`, and only then accepts one unique match. Existing explicit mappings and complete unique discovery remain unchanged. No target receives a native operation during refused discovery.

## Verification on October 27, 2026

- The added regression failed on the unchanged implementation: expected refusal was missing. The retained red log is linked under `docs/evidence/2026-10-27/mesh-integration/`.
- Corrected discovery plus existing RPC focused tests: 16 passed, zero failed.
- Complete cloud suite on Node 24.15.0: 371 passed, 12 explicit skips, zero failed (383 total). Actual Personal Commands process receipt `fd4adaaa-a227-4a6f-a240-fdfcf307bf4a`, exited zero at 06:15:39 UTC.

## Boundary

This patch neither installs an endpoint nor makes offline machines reachable. The owner Windows 10 PC was reachable through Personal Commands and could retrieve the Mesh HTTPS portal, but its Mesh service executable was missing at the later live inspection. Both Windows 10 Mesh identities were offline in the provider listing. The disappearance and Service Control Manager event 7031 require incident review before reinstalling. The specific actor that removed the files has not been established by this inspection.

Native recovery lifecycle retries are being qualified separately. They must not replace the installed d8e6b71a runtime with main indiscriminately: that installed branch contains additional Windows repairs absent from main. No Kocre IT portal integration belongs to this change.
