# FaceTime local handoff

The original GitHub adapter was a placeholder. It has now been implemented in place on the target Mac using a compiled Swift Accessibility helper and the existing registry contract.

## Implementation

- Full mode + local call enablement remain mandatory.
- Prepare opens the native **New** sheet, fills its unique recipient field, commits it, and verifies the sole recipient chip.
- Complete email addresses or full phone digits (prefer E.164) must match exactly. The observed call-options dropdown is excluded, directional formatting marks are stripped, and all formatted/raw address representations in the sole chip must agree. Formatting spaces/dashes/parentheses are normalized; last-four matching and contact-name guesses are refused.
- Confirm requires a matching preparation less than two minutes old, rechecks the visible recipient and unique enabled call button, then verifies context again in the native helper before pressing.
- Preparation is consumed before asynchronous confirmation inspection, preventing concurrent double-confirmation, and cleared when controlling a call. An uncertain replay never initiates a second call automatically.
- Missing, disabled, ambiguous, stale, changed, or unrecognized controls fail closed.
- Status exposes call controls rather than unrelated recent-contact history.
- Answer/decline/end use exact semantic labels. End can be used with the kill switch active, subject to normal Full/call gates.

## On-device evidence and remaining work

Real Mac prepare-only, wrong-target refusal, authorized outgoing call, and End passed. Status returned to New afterward with no active End control. Full mode was restored to Developer. No remote media connection is claimed. Incoming answer/decline remain **unverified** and require the owner to call from another device/account.

Do not claim incoming support works until those states are exercised. See `ADVERSARIAL-REVIEW-v0.4.md`, `OPERATIONS-v0.4.md`, and the root live checklist. Preserve semantic target verification, audit redaction, policy gates, and human authorization when resuming.
