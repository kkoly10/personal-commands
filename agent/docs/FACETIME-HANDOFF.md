# FaceTime local handoff

The GitHub copy keeps the FaceTime tool names registered, but the adapter is intentionally left as a Mac-local placeholder.

Codex should complete it on the target Mac after inspecting the existing registry contract and macOS Accessibility state. Do not claim FaceTime support is verified until the real Mac has been tested.

Requirements:
- preserve the existing policy gates and audit redaction behavior;
- prefer semantic Accessibility controls over fixed screen coordinates;
- verify the intended contact before any outgoing action;
- fail closed if the expected FaceTime control or target cannot be verified;
- add regression tests for wrong-target and missing-control cases;
- run the project's adversarial pass again after implementation.
