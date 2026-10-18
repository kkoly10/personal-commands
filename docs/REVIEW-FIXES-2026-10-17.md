# Post-merge review corrections — October 17, 2026

## Confirmed defects

Codex reviewed source `810f16a4054ca1053ab0aaa4a1d52aed20f66c19` after
[PR #2](https://github.com/kkoly10/personal-commands/pull/2) merged into
`4686b38ef5df81acb02b63cfb51085fa0567be91`. Both findings were confirmed:

1. The native Control app sent human routine requests to a hardcoded
   `127.0.0.1:8790`, ignoring the installed `MCP_HOST`/`MCP_PORT` configuration.
   This breaks valid custom-port and IPv6 installations. The currently installed
   Mac uses the default address, so this does not establish a historical outage.
2. The platform availability gate omitted `dev.http_probe`, blocking its shared
   Node HTTP handler on Windows and Linux before it could execute.

## Corrections

- Control reads its own immutable release's `.env`, with the same default,
  quoting, first-assignment and decimal port-clamping behavior as the service.
- Only the service's supported loopback hosts are accepted: `127.0.0.1`,
  `localhost`, and `::1`. Missing/unreadable configuration fails before credential
  enrollment. IPv6 addresses and download query parameters use `URLComponents`.
- `dev.http_probe` is explicitly portable. Other `dev.*` names and unavailable
  native capabilities remain blocked. Its existing URL, redirect and response
  limits are preserved. The Windows CI job includes local HTTP reliability tests
  and uses the isolated-state test preload.
- An adversarial disposable two-server test found that native `URLSession.shared`
  followed a redirect to another listener. The dedicated native session now
  refuses redirects, does not use shared cookies/credential storage, and the UI
  accepts only successful HTTP responses. No real credential was used in QA.

The URL handling follows Apple's documentation for
[URLComponents](https://developer.apple.com/documentation/foundation/urlcomponents)
and [refusing URLSession redirects](https://developer.apple.com/documentation/foundation/urlsessiontaskdelegate/urlsession%28_%3Atask%3Awillperformhttpredirection%3Anewrequest%3Acompletionhandler%3A%29?language=objc).

## Verification before installation

The new regression initially failed for both non-Mac platform settings. The
native connection fixture also required the missing production helper. After
the initial corrections, the adversarial redirect assertion failed with one
request reaching the second listener; it passes after the redirect fix.

Through the installed Personal Commands process tools:

- **526 tests passed**, zero failed/cancelled/skipped on this Mac.
- Native helper and Control app compiled; Control's ad-hoc signature verified.
- **17 isolated native Stop/Resume transaction checks passed**.
- **208 JavaScript modules** and exact dependency pins checked.
- Roadmap validation and disposable filesystem/process self-test passed.
- Dependency audit: zero vulnerabilities.
- Compiled production Swift connection code sent actual HTTP requests to
  disposable IPv4 and IPv6 servers on nondefault ports. Download queries,
  quoting/BOM/duplicate settings, invalid destinations, port edges, unreadable
  configuration and blocked redirects were exercised.
- Actual `AgentRuntime.call('dev.http_probe')` reached disposable HTTP servers
  with `darwin`, `win32`, and `linux` configuration. These are platform-gate
  regressions executed on macOS, not native Windows/Linux certification.

Private logs: `~/Documents/PC-Review-Fixes-QA-20261018/`.

## Installation and remaining scope

The previous live release was `a42d97992fe1c6d5ed623e66c5fb97ccfdcfaa6a`.
An immutable candidate rollout and post-install checks are the next step; a
passing source suite alone is not installed acceptance.

G2 remains owner-deferred. No live Stop/Resume, reboot/cellular acceptance,
production business mutation, Vercel deployment, or paid resource is part of
these corrections. Untracked Mail QA evidence remains untouched. These fixes
do not resolve or establish the cause of the separate ChatGPT rendering issue;
the manual clean-profile comparison remains pending. No roadmap gate is closed.
