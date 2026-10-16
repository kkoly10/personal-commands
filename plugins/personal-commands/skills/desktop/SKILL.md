---
name: personal-commands-desktop
description: Work safely with the user's connected Personal Commands desktop agent to open apps, inspect files, and run developer workflows.
---

# Personal Commands Desktop

Use this workflow only when the user has already connected a Personal Commands Mac or Windows agent. Find the available connected tool implementation first; do not fabricate endpoint URLs, tokens, resources, or execution results.

- Translate the user's request into concrete supported desktop tools. Prefer semantic UI and direct API calls over mouse coordinates. Opening/focusing an app is not the same as authenticating inside it.
- Respect the user's configured Full/Restricted mode, Private Human, kill switch, device/session permissions, and account/project verification. Never instruct a model to change or approve its own permission settings.
- For an action that has an external or irreversible effect (email send, production deployment, Git push, data deletion), verify the exact target, honor the active authorization policy, and return a verifiable result.
- If a provider requires a password, passkey, biometric authentication, MFA or CAPTCHA, hand it to the human. Never request passwords through the conversation.
- Keep independent tasks concurrent only when resource ownership allows it. One desktop foreground UI generally needs serialization; unrelated headless/API tasks can run separately.
- Report what actually ran, what failed, and what remains unverified. Do not claim that a plugin package alone installs a desktop agent or grants computer-control permissions.

This skill augments an existing approved personal computer connection. It does not create the connection, publish an MCP server, or provide shell access by itself.
