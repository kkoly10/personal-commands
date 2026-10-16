# Start here — Codex

Continue the existing Komlan Computer Agent Personal Edition. Do not rebuild it from scratch.

1. Read `CODEX_IMPLEMENTATION_PROMPT.md`.
2. Read `agent/README.md`, `agent/SECURITY.md`, and `LIVE_VALIDATION_CHECKLIST.md`.
3. Work from `agent/`.
4. Install dependencies and generate the lockfile.
5. Run all tests/checks before changing behavior.
6. Install and validate the agent on this Mac, including the macOS permissions required for the features being tested.
7. Complete the Mac-local FaceTime handoff in `agent/src/tools/facetime.mjs` using `agent/docs/FACETIME-HANDOFF.md`.
8. Connect the local MCP server to the intended AI client.
9. Run harmless connection smoke tests first.
10. Then run the live adversarial pass, fix reproducible findings, add regression tests, and rerun verification.

Do not claim a capability is working merely because the code exists. Verify it on the actual Mac.
