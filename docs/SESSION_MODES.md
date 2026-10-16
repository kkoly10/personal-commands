# Session Modes and Control Leases

> **Roadmap authority — 2026-10-15:** Desired contracts below are not fully implemented. Session expiry currently clears the remote privacy barrier (F08), and local marker activation does not fence in-flight results (F09). See [current gates](ROADMAP-REALIGNMENT-2026-10-15.md) and [status](ROADMAP-STATUS.json).

Session mode is an enforcement primitive, not just a UI label.

## PRIVATE_HUMAN

Purpose: confidential human-only remote session.

Human:
- live screen: allowed
- pointer/keyboard: allowed
- file UI: optional
- terminal UI: optional

AI/automation:
- screen snapshot/stream: denied
- Accessibility tree: denied
- filesystem: denied
- terminal: denied
- browser/app control: denied
- clipboard: denied

Entering this mode revokes active AI/automation capabilities immediately.

## HUMAN_WITH_AI

Human owns control by default.

AI permissions are separately selectable:
- observe screen
- read Accessibility tree
- read files
- terminal
- browser/apps
- request control

No permission is implied merely because an AI client is connected.

## AI_AGENT

AI may control approved computer surfaces.

Human viewer may watch.

Human input immediately pauses/preempts the AI control lease unless the user explicitly disables that behavior for a session.

## SHARED_CONTROL

Both are connected, but still use a control arbiter.

Recommended rule:
- exactly one active input owner at any instant;
- human input can take ownership immediately;
- AI must wait for ownership to be returned.

Avoid truly simultaneous pointer/keyboard injection. It creates race conditions and dangerous ambiguous actions.

## Control transition state machine

```
             user grants
   HUMAN -----------------> AI
     ^                       |
     | human takeover        | AI releases
     +-----------------------+

PRIVATE_HUMAN is a separate hard privacy mode.
```

## Sensitive operation rule

A session mode controls *who can access the computer*. Existing local policy still controls *what that actor may do*.

Example:
- AI_AGENT does not automatically allow deleting arbitrary data.
- PRIVATE_HUMAN prevents AI access but does not weaken macOS protections for the human.

## Visibility

Viewer must always show one of:

- PRIVATE — AI blocked
- HUMAN + AI — AI connected with listed scopes
- AI CONTROLLING
- HUMAN CONTROLLING

Do not rely on subtle color alone; include explicit text.


## In-flight actions and privacy barriers

A mode change creates a new policy/session epoch.

Tools and input events authorized under an older epoch cannot become newly effective after the transition.

For PRIVATE_HUMAN:
- queued AI input is dropped;
- AI screen/AX subscriptions are closed;
- pending AI responses that would reveal newly accessed private-session data are suppressed;
- new AI filesystem/terminal/browser/app operations are denied.

This prevents the race where AI begins an operation immediately before the human turns AI access off.

## Held-input cleanup

The control arbiter tracks keys/buttons currently held by each controller.

On lease revocation or disconnect, it must issue releases before another controller receives the lease.

This is required for modifier keys such as Command/Control/Option/Shift and for drag operations.

## Lifecycle and actor correction

Privacy is independent of transport/session TTL and persists until explicit authorized handback. Human identity, AI-client identity and automation identity must be authenticated separately from the authorization profile. Direct human requests remain possible in Private Human; AI and unattended automation remain blocked. Current deterministic dispatch still enters an AI-only gate (F10); do not declare that human path delivered.
