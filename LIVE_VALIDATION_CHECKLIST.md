# Live Mac validation checklist — October 14, 2026

The existing implementation was continued in place. This is a validation record, not a declaration that all integration work is complete. Details and remaining blockers: `agent/docs/ADVERSARIAL-REVIEW-v0.4.md` and `agent/docs/OPERATIONS-v0.4.md`.

- [x] npm install creates lockfile; lockfile committed locally; fresh npm ci/bootstrap passes
- [x] npm test passes: 69/69 on this Mac
- [x] npm run check passes: 65 JS modules, exact dependency pins
- [x] npm run self-test passes: 101 computer tools plus MCP capabilities tool
- [x] MCP binds only to loopback; authenticated HTTP/MCP and host/origin/route defenses tested
- [x] ACCESS_SCOPE=home reaches a newly created project
- [x] protected ~/.komlan-agent is denied to ordinary file tools, including recursive/ancestor operations
- [x] filesystem read/write/search/move/copy/Trash work
- [x] one-shot terminal works in temporary Full mode
- [x] persistent zsh session works in temporary Full mode
- [x] visible Terminal.app: node → Terminal is on; actual command created the expected marker file; Developer mode restored
- [x] process output/stdin/cancel works; output bounded; tracked groups terminated
- [x] Git disposable-repo flow works; push remains disabled
- [x] Safari original open/title/tabs/snapshot/form and secure broker tests passed
- [x] Safari final indexed tabs/navigation/native keyboard/cookie-authenticated download; synthetic verification and malicious-content fixture checks pass
- [x] Chrome open/title/tabs/snapshot/form/indexed tab switching/native keyboard/cookie download passed
- [x] Screen Recording screenshot works from installed service
- [x] Accessibility semantic inspect/focus/set field works; native keyboard tested in Chrome
- [x] wrong app blocks typing/credential insertion; wrong-window refusal tested in broker validation
- [x] Keychain test secret never returns through MCP/audit/idempotency/snapshot; both browsers independently confirmed insertion by DOM hash
- [x] wrong browser origin blocks credential fill; clipboard untouched; nonsecure fields refused by native broker
- [x] direct HTTPS download/progress/cancel/SHA/quarantine works; actual restart interruption and partial cleanup pass
- [x] app inventory/update discovery works
- [x] authorized Homebrew gh update 2.98.0 → 2.102.0; disposable direct-bundle rollback tested
- [x] system FaceTime signature/Gatekeeper assessment passes
- [x] System Settings agent sidebar selections: Appearance → General → Sound → Appearance verified by actual pane content
- [x] Mail visible draft + attachment works
- [x] authorized self-test mail + attachment sent; targeted Sent and Inbox checks confirmed receipt (including final send-result check)
- [x] FaceTime status/prepare-only + wrong-target refusal pass; activation and native phone-chip parsing fixed
- [x] authorized FaceTime outgoing/end: exact recipient verified; live End pressed; subsequent status has only New
- [ ] FaceTime incoming answer/decline: requires owner's call from another device
- [x] Finder reveal/archive/volumes work; disposable mounted DMG safely ejected
- [x] storage/battery/audio queries and macOS update discovery pass
- [x] notification visible delivery: owner confirmed seeing the exact local validation message
- [x] synthetic CAPTCHA/human-verification pauses browser and credentials and resumes after fixture resolution
- [ ] real CAPTCHA provider detection/human completion: not exercised; no solver/bypass implemented
- [x] kill switch blocks new side effects and stops tracked running processes/downloads
- [x] live adversarial pass on installed system completed for executable paths; identified UI blockers remain open
- [x] regressions added for reproduced code findings; final automated rerun passes
- [x] stable LaunchAgent reinstall/bootstrap/kickstart plus authenticated readiness verified
- [ ] actual logout/login or reboot persistence: requires coordinated user session
- [x] Codex MCP config enabled; authenticated protocol smoke tests pass
- [ ] intended AI client actually loads/invokes custom MCP tools: reload needed; absent from current tool catalog

Normal installed mode is Developer. Calls, send mail, updates/installs, unsigned apps, coordinate clicks, generic AppleScript, and Git push are disabled. Raw host execution remains trusted-owner execution, not an OS sandbox. Owner-authorized implementation commits published to GitHub main. Private test artifacts remain ignored/local.
