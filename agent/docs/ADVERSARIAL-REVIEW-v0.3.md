# Serial Adversarial Review — v0.3

This review was performed **after** implementing the full-laptop, terminal, FaceTime, and human-verification changes. Findings were fixed before packaging where practical.

## Pass 1 — Expansion review

### Finding: home/full-disk scope exposed the agent's own kill-switch/audit state

When `ACCESS_SCOPE=home`, `~/.komlan-agent` sits inside the permitted tree. Without an exception, the agent could use its own filesystem tools to inspect or trash the kill switch and idempotency state.

**Fix:** introduced `protectedRoots` and reserved the state directory from all normal filesystem tools, including symlink-resolved paths and non-existing child paths.

### Finding: visible Terminal.app could bypass `ENABLE_HOST_SHELL=false`

A separate Terminal.app capability that could run arbitrary commands would make the host-shell switch meaningless.

**Fix:** `terminal.app_run` now requires both `ENABLE_TERMINAL_APP=true` and `ENABLE_HOST_SHELL=true`, plus full mode.

### Finding: generic AppleScript could bypass shell policy with `do shell script`

Even if raw shell were disabled, AppleScript can execute shell commands.

**Fix:** `do shell script` requires the host-shell capability and is run through the same catastrophic/network/privilege classification layer. Generic AppleScript remains disabled by default.

### Finding: catastrophic `rm` classifier missed flag order and quoted root paths

The previous regex reliably caught `rm -rf /` in the simple case but could miss variants such as `rm -fr /` or a command embedded inside quoted AppleScript.

**Fix:** replaced it with a lookahead-based flag check that recognizes both `rf` and `fr` and quoted/root variants. Added regression coverage.

### Finding: CAPTCHA command blocking was initially too broad

Blocking any terminal command containing the word `captcha` would prevent legitimate development work such as `rg captcha src` or writing detection tests.

**Fix:** ordinary source-code searches remain allowed. The command classifier only flags a CAPTCHA term when it is combined with a known UI/browser automation mechanism. Semantic CAPTCHA controls remain blocked and the browser guard is the primary handoff mechanism.

### Finding: verification status was initially modeled as an idempotent side effect

Because the tool writes/clears a local guard, treating it as a normal side effect would allow operation-id replay to return stale status instead of checking the browser again.

**Fix:** it is treated as a live status operation; each call re-inspects the browser and updates the internal guard.

### Finding: FaceTime target verification using only the last four phone digits was weak

Four digits can collide with unrelated content in the FaceTime UI.

**Fix:** phone confirmation now requires at least a seven-digit suffix match; email targets require the email to be visibly present.

## Pass 2 — Remaining adversarial limits

### Raw shell cannot be made a true same-user sandbox

A sufficiently obfuscated program run through zsh/Node/Python can evade string-level command classification and act with the macOS user's permissions. This is a known architectural limit, not something v0.3 pretends to solve.

**Personal-edition decision:** accept this because the owner explicitly wants whole-laptop terminal control. Keep `ALLOW_CATASTROPHIC=false` as a high-value guardrail. If commercialized, move execution into a VM/container/sandbox worker.

### Generic UI coordinates are inherently stale

Coordinates can become wrong after window movement, notifications, dialogs, or layout changes.

**Mitigation:** semantic Accessibility is preferred; coordinate clicks require an expected application and remain a fallback.

### CAPTCHA detection is best-effort

Accessibility trees do not guarantee that every challenge inside every browser/iframe exposes recognizable text.

**Mitigation:** the tool guard catches common cases, and the agent operating rule still requires human handoff whenever a challenge is visually recognized. No claim of CAPTCHA solving is made.

### FaceTime Accessibility labels can change

The implementation targets current generic label patterns such as Accept/Decline/End/Call, but exact labels vary by macOS version and language.

**Mitigation:** status inspection is provided, call confirmation checks target text, and real-device validation is mandatory before considering FaceTime production-ready.

### Full-disk scope increases accidental blast radius

`ACCESS_SCOPE=full_disk` is intentionally broad.

**Mitigation:** recommend `home` as the normal personal default and use full disk only for workflows that actually need system/outside-home files.

## Verification after fixes

- 30 automated tests pass.
- Syntax/static check passes.
- Self-test passes.
- 68 tools are registered.
- Sensitive terminal, AppleScript, FaceTime, typing, clipboard, and file-write content is redacted/hashes in audit paths where applicable.

## Next adversarial pass

The next meaningful pass must happen **on the real Mac**, because the remaining unknowns are primarily OS behavior: TCC permissions, Accessibility trees, FaceTime UI state, Terminal Apple Events, Screen Recording, browser challenge presentation, and the MCP connection path.
