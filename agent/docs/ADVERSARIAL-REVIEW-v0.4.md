# Installed Mac adversarial review — October 14, 2026

Status: implementation continued in place; remaining human-assisted validation prevents declaring installation complete.

## Scope and evidence

macOS 26.3.1 / arm64, Node 26.7.0, npm 11.19.0. Stable user LaunchAgent installation, authenticated loopback HTTP MCP, both browsers, native Swift broker, disposable local files/repos/bundles/forms/disk image, and real authorized communication/update checks. Core live suite passed 13/13; automated suite currently passes 69/69. Private raw evidence is ignored under `agent/validation-artifacts/`; no screenshots, credentials, personal messages, or local `.env` are committed.

## Reproduced findings fixed

| Finding | Impact | Fix and regression evidence |
|---|---|---|
| macOS `/var` test fixtures disagreed with canonical `/private/var` paths | Baseline tests failed despite valid policy | Canonicalize test/self-test roots; original 8 failures resolved |
| Recursive lists/search and operations on protected-state ancestors | Semantic tools could expose or relocate internal state | Per-descendant checks, ancestor denial for copy/move/Trash/archive; live probes and regression |
| Prefix test rejected benign `..notes` | Legitimate paths falsely denied | Exact parent-component handling |
| Archive extraction accepted traversal and symlink members | Writes could escape destination or enter protected state | ZIP preflight validates names/types/duplicates/entry and expansion bounds before `ditto`; traversal/symlink regression |
| Single-file ZIP had wrong parent structure | Unexpected extraction layout | Keep parent only for directory archives; actual Mac roundtrip regression |
| Conflicting operation replay poisoned completed entry | Valid replay later became uncertain | Record failure only when current call owns reservation; regression |
| Expired in-memory operation could replay | Stale side effect incorrectly suppressed | TTL check at reserve; regression |
| Unterminated process output grew without bounds | Memory exhaustion | Byte/line bounds on buffered remainder; regression |
| Cancellation missed process descendants | Child processes could outlive session | Detached process groups and group termination; active kill-switch regression/live test |
| Kill switch did not stop already-running operations | Active tracked execution continued | Bounded monitor stops process groups and downloads; emergency termination remains possible |
| Signed URLs leaked in replies/persisted state | Access tokens could escape download broker | Strip userinfo/query/fragment everywhere public; generic errors; regression |
| Redirects could downgrade HTTPS or add URL credentials | Insecure or credential-bearing fetch | Manual bounded redirects and scheme/userinfo revalidation; regression |
| Download ID could address arbitrary state paths | Protected-state read risk | Validate IDs before path construction; regression |
| Interrupted old destination looked successfully recovered | False success, wrong content | Explicit interrupted status independent of destination; actual restart test and regression |
| Cancellation after restart could not clean partial download | Orphaned file/state | Validate exact owned partial path, remove it, persist cancellation; regression and live test |
| Concurrent file writes without overwrite collided | A writer could replace another writer's file | Unique exclusive temporary files and atomic exclusive publication; concurrent-writer regression |
| New destination could be overwritten during streaming | User file loss despite `overwrite=false` | Atomic exclusive publication via hard link; deterministic race regression |
| Quarantine failure happened after publication | Unquarantined final file left behind | Tag partial before publication; existing live quarantine checks pass |
| App rollback restoration errors were hidden | Owner could lose access to previous bundle | Report restoration failure and preserve backup; actual disposable-bundle assessment failure restores prior content |
| Coordinate fallback bypassed disable flag in Full mode | Unintended blind clicks | Enforce flag in all modes; regression |
| Dangerous menu labels bypassed Developer guard | Consequential UI actions accepted | Inspect item/subitem labels; regression |
| Global keyboard delivery could land in another app | Wrong-app typing | Native PID-bound events with app/window/focus recheck; real Chrome input and native wrong-app refusal regression |
| Chrome password focus remained on name field | Credential insertion unavailable; original validator misleadingly said ready | Explicit semantic `ui.focus_element`, assert secure focus; both browser DOM hashes verify exact secret insertion |
| Original credential path used clipboard/plain focused fields | Secret spill/focus risk | Native secure-field setter; origin checks before/after retrieval, focus/window identity checks, no clipboard use; live wrong-origin/redaction/clipboard tests |
| Browser tab delimiter became literal `tab` | Tab metadata unusable | JXA emits structured JSON with validated indices; live switch/navigation and separator regression |
| Static visible text omitted from snapshots | Challenge/injection text not detected | Expose static text labels, still redact secure field values; live synthetic challenge and malicious-content fixtures |
| Verification guard could clear from another browser | Unresolved challenge automation resumed | Browser-specific resolution; credential actions also paused; malformed guard fails closed; regression/synthetic live test |
| Audits retained replacement/interpreter bodies or error messages | Sensitive values could persist | Hash sensitive bodies and interpreter payloads; error code/name only; regression and private test-secret scan |
| Foreground activation failed for FaceTime/Finder | Integration stopped on wrong app | Launch Services open before activation, with foreground verification; real FaceTime outgoing/end passes |
| Native phone chip has duplicate display/raw address plus call-options popup | Valid preparation falsely refused | Exclude only the observed exact call-options widget, strip direction marks, require all chip address representations to equal full target; regression and real call |
| Concurrent confirmations could both observe pending preparation | Duplicate call risk | Consume preparation before asynchronous inspection; concurrent-confirm regression |
| Tests could exercise an old native binary after compilation failed | False validation success | Atomic native build, source/binary manifest, hash checks at check/install/runtime; drift regression |
| Static labels displayed from AXValue were not actionable by their shown name | Settings sidebar control falsely missing | Match static visible value consistently; set AXSelectedRows on the owning outline; live Appearance → General → Sound → Appearance regression passes |
| FaceTime placeholder/weak targeting | No usable or safely bounded adapter | Native semantic prepare/confirm, sole complete recipient, expiry, target recheck, missing controls fail closed; prepare-only live test and wrong-target regressions |
| Unauthenticated health route and loose MCP path | Local request access and route confusion | Authentication on health/MCP, exact routes, Host/Origin validation; live 401/403/404 checks |
| Filtered live validator tried deleting a Keychain item it never created | Successful filtered checks failed during cleanup | Track item ownership and delete only after successful creation; filtered/failed-creation regressions |
| Browser validator reused page titles/download filenames | Old page or overwritten existing download produced false failures | Unique per-run page marker and attachment filename, wait for actual native field/value; session-cookie fixture regression and both-browser live passes |
| Notification acknowledgement claimed visible delivery | API acceptance could be mistaken for a visible banner | Return requested=true, deliveryVerified=false; regression. The owner separately confirmed the actual validation banner |
| Live validators returned exit 0 even when rows failed | Automation could mistake failed checks for success | Shared exit-result helper and regression; final passing scripts exit 0 |
| Installer announced startup before readiness | Immediate checks failed before service bound its port | Authenticated readiness polling before reporting success; installed startup retest |
| State directory aliases could evade lexical protection | Internal state exposure under alternate spelling | Reject direct state symlink and canonicalize parent; config regression |
| Fragile checkout-relative installation | Moving project could break service | Stable Application Support copy, escaped plist, bootstrap retry, preserved private env; repeated real service restarts |

## Remaining limitations and blockers

1. **Terminal permission resolved:** native Automation inspection now shows node → Terminal on. The installed `terminal.app_run` ran `printf visible-terminal-ok > visible-terminal.txt`; the validator read the exact marker file and passed. Developer mode was restored. A leftover password dialog was dismissed without entering a password; Terminal remained on. CUA's restriction on selecting Terminal UI was not bypassed; this check used the project's explicitly requested Apple Events adapter.
2. **Safari final flow resolved:** indexed tabs/navigation, native keyboard input, and cookie-authenticated download pass. Synthetic verification pause/resume and malicious-content fixtures pass in Safari and Chrome. Test pages now have unique titles and downloads have unique filenames, preventing false failures from reload timing or reuse of an existing filename. Safari's local-site download approval was handled explicitly. Earlier AppleEvent -1712 timeouts are no longer reproduced; their underlying cause is not established.
3. **Client connection:** Codex MCP configuration is enabled and authenticated protocol tests pass; custom tools are absent from this conversation's tool catalog. Client reload plus direct tool smoke tests still need validation.
4. **FaceTime incoming states:** outgoing preparation/confirm/end were exercised with the owner-authorized number; End appeared during the call and subsequent status had only New. This verifies outgoing and end controls, not remote media connection or incoming handling. Incoming answer/decline need calls from another device/account. Missing/unrecognized controls and contact-name substitution still fail closed.
5. **Settings selections resolved:** static labels can report AXPress success without navigation, and row AXShowDefaultUI did not open the pane. The agent now sets AXSelectedRows on the owning outline, with app/window/kill-switch rechecks. Actual Appearance → General → Sound → Appearance navigation passes; the live regression checks pane content, including General's possibly empty window title.
6. **Persistence:** repeated LaunchAgent bootout/bootstrap/kickstart and restart recovery pass. Actual logout/login or reboot has not been performed; it requires coordination to avoid disconnecting this work.
7. **CAPTCHA:** only owned synthetic detection/pause/resolution was tested. No real challenge was solved or bypassed. Detection is heuristic and can miss unfamiliar provider UI.
8. **Security model:** this is a trusted-owner host agent. General-purpose allowlisted interpreters, npm scripts, and Git hooks are not sandboxed even in Developer mode. Browser text was observed as data and protected semantic reads were denied; this is not a proof that an AI client will always resist prompt injection. No blacklists or semantic scopes can guarantee containment of arbitrary owner-authorized code.
9. **Notifications:** the owner confirmed seeing the exact local validation message. Tool responses acknowledge a request only; visibility is not automatically guaranteed by AppleScript.
10. **Update/install scope:** authorized Homebrew `gh` update from 2.98.0 to 2.102.0 passed. Disposable app-bundle rollback and system FaceTime signature/Gatekeeper passed. A production app replacement/PKG authentication, App Store updates, and Homebrew downgrade rollback were not exercised.

Normal installed mode was restored to Developer after every temporary Full-mode test. Calls, mail sending, app updates/installation, coordinate clicks, generic AppleScript, unsigned installs, and Git push remain disabled. The owner-authorized implementation commits were published to GitHub main.
