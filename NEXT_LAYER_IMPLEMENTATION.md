# Personal Commands — Next Implementation Layer

The next layer is **command-by-command runtime qualification and self-recovery**, not further approval engineering, signing enrollment or commercialization. Full Control is already activated and verified on the installed personal Mac release; normal phone-originated tasks should not require another Mac-local interaction.

Read [roadmap realignment](docs/ROADMAP-REALIGNMENT-2026-10-15.md), [quality findings](docs/FOUNDATIONAL-QUALITY-REVIEW-2026-10-15.md) and [status](docs/ROADMAP-STATUS.json) first. The old v0.5-only order is preserved [here](docs/roadmap-history/2026-10-15/NEXT_LAYER_IMPLEMENTATION.md).

## Immediate sequence — command-first override (October 16)

1. Inventory all Git branches and dirty worktrees without resetting or re-merging ancestor code. See [branch audit](docs/evidence/2026-10-16/branch-reconciliation.json). Preserve three unique owner signing/research branches but defer them.
2. Validate the [real tool inventory](docs/TOOL-QUALIFICATION-MATRIX-2026-10-16.json): reproduce each tool result with an independent postcondition; distinguish ChatGPT discovery, system conditions and real handler failures.
3. Fix observable failures: Chrome segmentation-fault recovery and session tabs, missing callable tool bindings, resource-lock contention during read-only local API inspection.
4. Complete FS-0..FS-9 with disposable full-stack projects, read-only external project identity checks, reversible development-only writes when suitable, and no unnecessary preview builds.
5. Run at least 100 distinct real tasks, record retries, false blocks, wrong targets, latency and actual recovery; target >=95% success on supported tasks.
6. Defer new remote-owner approval, signing and commercial extensions until tool qualification demonstrates need. Preserve existing Full, Private Human, kill switch and actual OS/provider boundaries.

## Deferred but retained v0.5 definition of done

- Another browser on the same LAN can connect using a short-lived pairing token.
- Viewer shows a selected Mac display with acceptable interactive latency.
- Mouse movement/click, scrolling, keyboard, modifier keys and text entry work.
- Coordinate mapping remains correct when the viewer is resized.
- Session survives transient network loss and reconnects.
- Multiple-display metadata is correct.
- Human can enter Private Human mode and the Mac agent rejects AI screen/files/terminal/UI access for that session.
- Human takeover preempts any AI control lease.
- No screen frames are written to disk by default.
- Kill switch immediately stops remote input and capture.
- Post-implementation adversarial review is completed and regression tests cover reproduced failures.

## v0.5 security/reliability corrections from architecture adversarial pass

- No plaintext remote desktop session is acceptable, even on LAN. Use HTTPS/WSS with a development certificate or another encrypted private-network path. If secure transport is not established, remote view does not start.
- Pairing tokens must be high entropy, short lived, single use, rate limited, and never stored in browser localStorage.
- Viewer session credentials remain in memory and are revoked on disconnect/expiry.
- A visible Mac-side indicator must show when screen sharing is active.
- Every input event carries the current control-lease epoch. Events from an older lease are discarded immediately.
- On disconnect/revoke/takeover, synthesize key-up/mouse-up for held inputs so Command/Option/Shift or mouse buttons cannot remain stuck.
- Private Human transition is a barrier: revoke AI capabilities, invalidate queued AI input, close AI screen/AX streams, and prevent in-flight responses from exposing new private-session data.
- Input/frame queues must be bounded with rate limits/backpressure.
- ScreenCaptureKit display metadata must include macOS global origin, point size, pixel size, scale factor, and rotation so Retina/multi-monitor/negative-origin layouts map correctly.

The full preserved capture/transport/input design remains in [Human Remote Architecture](docs/HUMAN_REMOTE_ARCHITECTURE.md). Capture source and transport stay independent. The new multi-client and deterministic slices are partial, not replacements for these commitments.

## Superseding the obsolete native Trusted Owner enrollment gate

Owner explicitly chose a simple local Trusted Host control panel. Build/test/install its **Restricted-default** release, have owner click Enable Full Control directly, verify live mode/rollback/revocation and resume original FS-0..FS-9. The Secure Enclave/Xcode/protected-broker roadmap is optional later hardening, not a prerequisite. See [implementation checkpoint](docs/SIMPLE-FULL-CONTROL-2026-10-16.md).
