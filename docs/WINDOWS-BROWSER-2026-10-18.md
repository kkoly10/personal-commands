# Windows browser continuation

Scope SCOPE-018; native browser tools complete the next Windows functional slice. Existing Mac tool contracts and the owner's approval choices remain unchanged. The seven Windows providers are browser.open_url, browser.front_url, browser.front_title, browser.list_tabs, browser.navigate, browser.switch_tab and browser.verification_status.

Microsoft Edge and Google Chrome are supported, using a persistent Personal Commands browser profile. Websites may require an initial sign-in there. General Windows UI tools continue to operate browser windows as other applications. The tool result includes nativeApp and browserPid to bridge browser work to native app/window control.

The browser process is launched by the existing interactive Windows executor and inherited process ownership. The provider reconnects after its own object is recreated, checks actual process identity/profile and matches the profile's current browser endpoint. No personal browser profile or exported cookies are imported. Chrome 136+ requires a separate user-data directory for its debugging interface. This is ordinary browser integration, without new execution approval prompts or a new security-product workflow.

## Serial adversarial pass

| Weak design | Reproduction and fix | Evidence |
| --- | --- | --- |
| Tab indices silently redirect after closure/restart | Windows navigation and switching require the stable tab ID from the current catalog result. A mismatched or removed tab fails before an action. | Real Chrome and Edge fixtures reject mismatched/closed IDs; runtime regression rejects missing ID before provider invocation. |
| Navigation returns the previous document as success | Wait for the returned navigation loader and the new document's completed state; return the actual final URL. | Delayed fixture response independently records delivery; tool must not return before that effect. |
| Corrupt saved endpoint reaches another browser | Verify the actual process executable and profile, then match the current DevToolsActivePort record before connecting. | Tampered endpoint regression fails before connection. |
| A page forges focus/visibility methods | Fixed observation expressions run in a separate browser world. Action targets use explicit IDs. | Both fixtures override document focus/visibility in their main world; tab selection still verifies correctly. |
| Unsupported URLs create a browser anyway | Validate HTTP(S) destination before launching or creating a tab. | file URL is rejected with no running managed browser. |
| Metadata advertises a Mac implementation on Windows | Register real Windows providers and publish their platform schemas. | Candidate advertises 87 supported capabilities including task/routine extras; installed cloud acceptance follows installation. |

Two physical browser integration cases pass on this PC, with actual Chrome and Edge, isolated fixture profiles and local purpose-built pages. They cover URL/title/tab discovery, opening, navigation, tab switching, stale IDs, slow navigation, profile reconnection, modified state and bounded verification results. Thirty-three device/platform/process regressions passed before the additional stable-target runtime case, which also passes. The Mac remains offline and its latest full suite result predates these Windows browser changes; no new full-Mac-suite pass is claimed.

Remaining acceptance: publish/install the candidate, run the browser workflow through the actual cloud MCP, then record resulting capabilities and source. Physical reboot/sign-in and longer outage soak remain open. Browser tabs and unsaved page state are not guaranteed to survive a worker crash; the persistent profile can be reopened, and the agent must rediscover current tab IDs.

Sources: [Chrome profile requirement](https://developer.chrome.com/blog/remote-debugging-port), [Chrome DevTools Protocol](https://chromedevtools.github.io/devtools-protocol/).

## Native form bridge follow-up

Actual browser form tests found and repaired three additional native integration weaknesses: background window activation needed temporary input-queue coordination and a verified foreground result; ui.focus_app ignored caller-supplied PID/window IDs; and repeated labels in a dynamic UI tree needed exact element IDs rather than name-only matching. The provider now filters the actual requested window, exposes elementId in snapshots, accepts that selector in semantic actions, deduplicates repeated runtime IDs, and verifies asynchronous value updates before reporting success. Focused child elements are checked against the selected window ancestry, allowing browser renderer controls without accepting another window.

The owned native desktop fixture rejects a mismatched PID, rejects ambiguous labels without an exact selector, and independently verifies the selected duplicate button effect. Browser bridge tests on Chrome and Edge independently confirm submitted Unicode text plus native keyboard input. These passed with the source native helper while browser operations used the installed cloud route (nativeDesktopRoute: source_local); installation and a wholly installed-cloud run follow before live closure. No execution approvals were added.

## Installed acceptance

The published installer successfully updated the existing Windows identity. The installed agent advertises 87 supported tools in Full mode. Both Chrome and Edge completed the actual cloud MCP workflow: open/list/title/URL, switch, reject a mismatched tab ID, navigate, focus the selected native window, inspect its field, set Unicode text, append native keyboard input, invoke its button and independently verify the submitted HTTP form value. The record is windows-browser-cloud.json with nativeDesktopRoute=installed_cloud. The owned native desktop fixture also passed through the installed cloud route, including wrong-PID rejection and exact duplicate-button selection. One earlier fresh fixture process launch failed in the test harness with spawn UNKNOWN; a rerun succeeded. Its cause is unqualified and not presented as a repaired product defect.

Thirty-four focused device/platform/process regressions pass. Two real browser transport cases pass. The initial whole Windows suite still has Mac-specific assumptions and is not claimed wholly green. Reboot/sign-in, extended uptime and additional display configurations remain open commercial acceptance. The Mac connection recovery and ChatGPT metadata refresh are separate unfinished connection work. No new execution approvals or security-product features were added.
