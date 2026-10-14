# FaceTime local handoff

The original GitHub adapter was a placeholder. It has now been implemented in place on the target Mac using a compiled Swift Accessibility helper and the existing registry contract.

## Implementation

- Full mode + local call enablement remain mandatory.
- Prepare opens the native **New** sheet, fills its unique recipient field, commits it, and verifies the sole recipient chip.
- Complete email addresses or full phone digits must match exactly. Formatting spaces/dashes/parentheses are normalized; last-four matching and contact-name guesses are refused.
- Confirm requires a matching preparation less than two minutes old, rechecks the visible recipient and unique enabled call button, then verifies context again in the native helper before pressing.
- Preparation is cleared when confirming or controlling a call. An uncertain replay never initiates a second call automatically.
- Missing, disabled, ambiguous, stale, changed, or unrecognized controls fail closed.
- Status exposes call controls rather than unrelated recent-contact history.
- Answer/decline/end use exact semantic labels. End can be used with the kill switch active, subject to normal Full/call gates.

## On-device evidence and remaining work

Real Mac prepare-only and wrong-target refusal passed. Wrong-target/missing-control/formatting regressions pass. Outgoing/end and incoming answer/decline remain **unverified**: the Mac currently refuses to change foreground focus from Chrome, so the authorized outgoing test was stopped before dialing. Incoming tests require the owner to call from another device.

Do not claim live call support works until those states are exercised. See `ADVERSARIAL-REVIEW-v0.4.md`, `OPERATIONS-v0.4.md`, and the root live checklist. Preserve semantic target verification, audit redaction, policy gates, and human authorization when resuming.
