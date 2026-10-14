# FaceTime Automation

## Supported actions

- Inspect current FaceTime Accessibility state.
- Prepare a call to a phone number or email address.
- Confirm a prepared call after target verification.
- Answer an incoming FaceTime call.
- Decline a call.
- End or leave a call.

## Why call initiation is split

macOS presents a confirmation step for FaceTime URL calls. The agent first opens the requested FaceTime target, then the confirm tool checks that the requested target is visible in the FaceTime accessibility tree before pressing a call control.

This reduces the chance of calling the wrong person due to stale UI state.

## Requirements

- FaceTime signed in and configured on the Mac.
- Accessibility permission for the process hosting the agent.
- `AGENT_MODE=full`
- `ENABLE_FACETIME=true`
- `ALLOW_FACETIME_CALLS=true`

## Live-test requirement

The exact Accessibility labels for Accept/Decline/End/Call can vary by macOS version, language, and FaceTime state. These tools are implemented but remain unverified until run against the owner's actual Mac.
