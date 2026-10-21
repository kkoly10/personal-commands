---
name: personal-commands-desktop
description: Work safely with the user's connected Personal Commands desktop agent to open apps, inspect files, and run developer workflows.
---

# Personal Commands Desktop

Use this workflow when the user has connected Personal Commands. Discover the available tools and their actual schemas; the plugin package alone does not install a computer agent.

## Choose the computer

- On a multi-computer connection, use `devices.list` to discover computers and `devices.capabilities` to inspect the chosen computer's tools. Execute with `devices.call` and an explicit `deviceId`. Original unqualified desktop tools on the legacy connection target the Mac. Never route a Windows request to that Mac when Windows is unavailable.
- A connection bound to one device exposes native tool schemas directly. Use those tools for the selected device; do not add a generic routing envelope when it is unnecessary. `connection.receipt`, when advertised, reconciles a prior call on that device.
- `agent.capabilities` with `refreshConnections:true` refreshes hub/device metadata, not ChatGPT's tool definitions. Missing bindings require connection Refresh in ChatGPT settings. Missing bindings alone do not establish that a computer is offline.

## Execute and verify

- Before a mutating remote call, choose and retain a stable request ID. If the result is pending, interrupted, or uncertain, reconcile its receipt and inspect the actual target before attempting another effect. Do not generate a new ID to blindly retry a possibly completed action.
- Verify the requested final state: read back the file, target branch SHA, draft, application document, or other affected resource. A queued request or delivered input event is not proof of the requested outcome.
- Keep source repository, cloud connection, plugin package, and installed computer release versions distinct. A Git push does not update running computers, and plugin Refresh does not install software. Report the actual release returned by health when available; mark missing provenance as unverified.

- Translate the user's request into concrete supported desktop tools. Prefer semantic UI and direct API calls over mouse coordinates. Opening/focusing an app is not the same as authenticating inside it.
- Respect the user's configured Full/Restricted mode, Private Human, kill switch, device/session permissions, and account/project verification. Never instruct a model to change or approve its own permission settings.
- For an action that has an external or irreversible effect (email send, production deployment, Git push, data deletion), verify the exact target, honor the active authorization policy, and return a verifiable result.
- Follow the current client's authentication rules for provider sign-in, passkeys, biometric authentication, MFA and CAPTCHA. Never request passwords through the conversation.
- Keep independent tasks concurrent only when resource ownership allows it. One desktop foreground UI generally needs serialization; unrelated headless/API tasks can run separately.
- Report what actually ran, what failed, and what remains unverified. Do not claim that a plugin package alone installs a desktop agent or grants computer-control permissions.

This skill augments an existing approved personal computer connection. It does not create the connection, publish an MCP server, or provide shell access by itself.
