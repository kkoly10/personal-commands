# Personal Commands

Private repository for **Komlan Computer Agent — Personal Edition**.

The implementation is checked into **`agent/`** so Codex can clone this repository, install it directly on the Mac, validate the real macOS integrations, and continue improving it.

## Current handoff

- Version: **Personal v0.4**
- Source: `agent/`
- Codex execution brief: `CODEX_IMPLEMENTATION_PROMPT.md`
- Live Mac QA: `LIVE_VALIDATION_CHECKLIST.md`
- Whole-home design: current and future projects are covered through `ACCESS_SCOPE=home`; the agent is not limited to today's repositories.
- hCaptcha/CAPTCHA: human handoff only.
- Serial quality rule: implement → test → adversarial pass → fix → test again.

### Important FaceTime note

All v0.4 runtime source is present in `agent/` except that `agent/src/tools/facetime.mjs` is a safe handoff adapter. Codex should implement and validate the live FaceTime Accessibility adapter **on the target Mac**, where actual FaceTime labels, permissions, and confirmation behavior can be tested. See `agent/docs/FACETIME-HANDOFF.md`.

## Start

```bash
git clone git@github.com:kkoly10/personal-commands.git
cd personal-commands/agent
npm install
npm test
npm run check
npm run self-test
```

Then follow the Codex implementation prompt from the repository root.
