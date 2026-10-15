# FaceTime Automation

## Supported actions

- Inspect current FaceTime Accessibility state.
- Prepare a call to a phone number or email address.
- Confirm a prepared call after target verification.
- Answer an incoming FaceTime call.
- Decline a call.
- End or leave a call.

## Why call initiation is split

The Mac-local adapter uses the native New sheet instead of a URL handoff. It verifies the sole complete recipient after committing the field. Confirm requires a fresh matching preparation, rechecks target/context, and presses the unique enabled FaceTime button. Changed targets and contact-name substitutions fail closed.

This reduces the chance of calling the wrong person due to stale UI state.

## Requirements

- FaceTime signed in and configured on the Mac.
- Accessibility permission for the process hosting the agent.
- `AGENT_MODE=full`
- `ENABLE_FACETIME=true`
- `ALLOW_FACETIME_CALLS=true`

## Live-test requirement

The exact Accessibility labels for Accept/Decline/End/Call can vary by macOS version, language, and FaceTime state. These tools are implemented but remain unverified until run against the owner's actual Mac.

## Installed validation status — October 14, 2026

Prepare-only and wrong-target refusal passed on the Mac. The authorized outgoing/end test passed after fixing activation and phone-chip parsing. Status confirmed the call ended. Incoming answer/decline remain unverified; consult `FACETIME-HANDOFF.md` and `ADVERSARIAL-REVIEW-v0.4.md`.
