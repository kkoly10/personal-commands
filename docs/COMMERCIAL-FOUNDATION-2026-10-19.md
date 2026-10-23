# Installation and agent-call foundation — October 19

Owner-authorized isolated continuation. Base: `eab0aa307ae568cc4ea0e7014c90ac618a2512b5`.
This is not a public release, live installation or commercial qualification.

## Research and observed friction

The [official Desktop Commander setup](https://github.com/desktop-commander/remote-desktop-commander/blob/main/docs/SETUP.md)
uses a local `npx` command, account pairing and one hosted MCP URL. Its documented
remote agent runs in the foreground. The plugin still needs that local process.
Our existing authenticated runtime and outbound cloud worker already provide
the corresponding execution/relay architecture. Replacing those is unnecessary.

Source inspection found these costs:

- New Mac setup needs a checkout, dependency installation, Swift compilation,
  configuration and separate installation scripts. The Windows setup already
  packages more of this, but requires separate platform acceptance.
- The legacy cloud endpoint combines 122 fixed-Mac tools with six device tools.
  A Windows specialist must first obtain the native schema and then place it
  inside the generic `devices.call` argument object. Native argument validation
  and tooling discovery are unnecessarily separated.
- Installation scripts, pairing, cloud credentials and runtime configuration
  are mixed in user-facing instructions. Developers need these details; users
  need download/open, pair, connect and useful status/recovery.
- One owner's bearer credential and a production application's shared free
  database are operational prototypes. They are not commercial account isolation
  or independent service availability. The recent database outage does not
  justify pretending that local files can execute while their computer is off.

## Proposed slices and adversarial design review (before implementation)

1. Build a relocatable Mac companion archive from the existing pinned runtime,
   dependencies, official Node executable and existing native helpers. One
   launcher offers `connect`, `remote`, `local`, `client-config`, `status`, and `doctor`. No checkout,
   npm install or native compilation on the recipient's machine. Continue to
   use the existing state, owner selection, stop, privacy and authority mutex.
2. Add an optional compact hub endpoint and an immutable device-bound endpoint.
   Expose that device's actual schemas directly, optionally filtered by exact
   tool names. Calls still go through the same authenticated ConnectionStore,
   receipts, DeviceWorker and AgentRuntime. Preserve the legacy endpoint.

| Challenge | Correction / acceptance |
| --- | --- |
| A global selected device misroutes another agent | Device is bound in the connection URL; no mutable global target or offline fallback. |
| A specialist receives Mac-only tools or stale schemas | Read the selected device's current catalog per request; reject malformed catalogs; filter is presentation, not authorization. |
| Simpler calls duplicate a timed-out effect | Preserve durable request IDs and read-only receipts; accept an optional stable UUID in MCP request metadata; never retry effects automatically. |
| A lost enrollment ACK consumes a one-use invitation | Persist an attempted-pairing record before submission; uncertain outcome remains explicit and is not blindly retried. Account-side recovery is still a gap. |
| A second standalone executor bypasses an active stop | Use the same state defaults and authority mutex; never clear stop/privacy or select Full; disposable tests inject their own runtime configuration. |
| Status says connected from an old file | Report cached observations, age and local process liveness separately; only an actual probe can claim current reachability. |
| Packaging copies credentials, WIP or absolute developer paths | Curated input set, exact inventory, dependency pin/native checks, no .env/state/credentials; relocatable Node launcher and atomic output. |
| Bundled checksums are mistaken for publisher authentication | Explicitly report development/ad-hoc artifact; public signing/notarization and update trust remain open. |
| Tests become a commercial guarantee | Separate unit/model tests, actual owned execution, platform checks and unperformed external/new-machine acceptance. |

The MCP interface follows [native tool discovery and schemas](https://modelcontextprotocol.io/specification/2025-11-25/server/tools).
No model framework, new workflow engine, new role system or per-command approval
is needed for these changes. Original roadmap commitments remain retained.

## Implemented interfaces

The optional cloud routes are source-only in this checkpoint:

| Connection | Purpose |
| --- | --- |
| `/mcp` | Existing 128-tool fixed-Mac + device interface, preserved for compatibility. |
| `/mcp/hub` | Six device tools for discovery, selection, generic dispatch and receipt recovery. |
| `/mcp/device/<explicit-device-uuid>` | Selected device's current native schemas and a read-only `connection.receipt` tool. |
| Same URL with `?tools=filesystem.read,filesystem.write` | Optional exact-name presentation filter. No additional authority and no role engine. |

`devices.select` returns the bound URL. A specialist selects its connection once,
then calls, for example, `filesystem.read({path: ...})`. It need not repeatedly
nest ordinary tool arguments inside `devices.call`. Each request re-reads the
current catalog. Offline targets do not fall back to another computer. A broken
catalog withholds native dispatch while leaving durable receipt lookup available;
its unavailability is explicit in the server instructions and receipt description.

For a mutation whose response might be lost, the client may generate its stable
UUID **before** submission in MCP request metadata:

```json
{
  "name": "filesystem.write",
  "arguments": {"path": "/owned/example.txt", "content": "example"},
  "_meta": {"personalcommands/requestId": "6b4e4c45-5f8c-42a1-a524-893a22877254"}
}
```

`connection.receipt({requestId: ...})` observes the original outcome. No automated
retry is added. Without a preselected ID, a completely lost response still needs
careful reconciliation; do not create a new operation to discover the old result.
Receipt retention remains the existing 24 hours.

### Companion artifact

The build script assembles the existing runtime, pinned production dependencies,
matching Node 24 executable/license and already built native helpers. It produces
an inventoried **development directory**, suitable for an archive. It does not
install, register a service, contact an account or change owner permissions.
The recipient launcher uses bundled Node, relative paths and existing state.
Build tooling is required only on the developer's Mac.
The first-party native Control app was compiled for regression checks; it is
not bundled into this portable research archive. A public installer must finish
that UI integration before a new customer's Full/Stop controls are qualified.

Build from a clean checkpoint:

```sh
node agent/scripts/build-companion.mjs \
  --output /absolute/new/companion-directory \
  --node /absolute/path/to/node24 \
  --node-license /absolute/path/to/matching-node-LICENSE
```

Recipient/development use:

```sh
./personal-commands remote /path/to/connection.pcdevice
./personal-commands status
./personal-commands doctor
./personal-commands client-config
```

The connection file stays outside the immutable package; a setup folder may put
it beside the companion directory. `Start Personal Commands.command` accepts
that layout. A normal restart reuses the private saved connection. A lost pairing
acknowledgment leaves an explicit uncertain attempt and prevents blind reuse of
the one-use invitation. Existing connections are never overwritten, including a
concurrent save by an older entry point. Public account-side reconciliation of
an uncertain first enrollment is still unbuilt.

`local` is an alternative standalone stdio entry point for local clients; the
generated `mcpServers` configuration contains no credential. Local and remote
foreground modes currently use one executor per computer. Concurrent desktop
and cloud clients should use the existing shared authenticated runtime; a busy
authority is refused, not replaced or bypassed. The portable companion has not
yet unified both transports into one consumer service. Do not describe that as
a finished local-plugin installer.

`doctor` distinguishes package consistency, cached status, unverified process
identity and unprobed runtime/OS permissions. A stale `connected` file cannot
prove current connectivity. No command selects Full Control, clears a stop,
changes privacy, grants TCC permissions, disables Gatekeeper or installs a daemon.

## Interface measurements

Reproduce with `node cloud/connection/scripts/measure-interface.mjs`:

| Source-contract surface | Tool definitions | Definition JSON bytes |
| --- | ---: | ---: |
| Legacy | 128 | 82,223 |
| Compact hub | 6 | 4,589 |
| Whole native connection | 123 | 74,054 |
| Four selected native tools + receipt | 5 | 3,169 |

The selected specialist example cuts definition bytes by approximately **96.1%**.
Its ordinary read argument object is 29 bytes instead of a 113-byte device/tool
wrapper. These are actual serialized source schemas on an owned loopback MCP
fixture, not token counts, client acceptance, latency gains or reliability scores.
Native catalog loading still performs cloud reads per request; no backend
throughput improvement is inferred from smaller model-facing schemas.

## Adversarial findings and corrections

- Initial new endpoint tests failed because the routes did not exist. Those
  are capability baselines, not eight historical security vulnerabilities.
- Vendor tests were initially included in the portable dependency copy. A
  failing artifact inspection led to their exclusion; copied runtime/dependencies
  still execute and pass readback checks.
- The setup-file location originally conflicted with immutable inventory. The
  launcher now accepts a sibling file, without putting credentials in a package.
- A separate older enrollment path could save a connection during an in-flight
  invitation. The reproduced test showed the new writer overwriting it. Atomic
  publish-without-replace now preserves that exact concurrent record and reports
  the uncertain enrollment.
- A build output inside its own source lacked an early preflight refusal.
  The guard now rejects it before copying/building, with no fixture residue.
- Broken catalog metadata initially stranded a prior command's receipt. The
  reproduced 400 is retained. Native calls remain rejected while the read-only
  receipt is now accessible with explicit degraded-catalog information.
- A full-suite fixture compared `/var/...` with its canonical `/private/var/...`
  path and failed. Canonical comparison corrected this test false negative;
  runtime protection was already correct. The original failure is retained.

The full local HTTPS/PostgreSQL experiment independently reads final file bytes
and checks queue receipts, rather than trusting a workflow's success claim. It
exercises two targets, wrong-root refusal, lost caller response, result ACK loss
after commit, changed-payload replay, process loss before result submission,
reconnect, Private Human and disposable Stop. A local effect followed by a lost
uncommitted receipt stays **unknown**; it is never reported as a safe retry.

## Commercial work still required — in priority order

1. **Account pairing and client sign-in:** replace founder-wide static ingress
   configuration with standard account/device enrollment and per-account device
   ownership. Follow [MCP HTTP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization).
   Reuse runtime policy; no per-command login, approval or enterprise role system
   is required. Complete account-side recovery of uncertain first enrollment.
2. **Distributable installer and updates:** Developer ID signing/notarization,
   publisher-authenticated artifacts, automatic start, transactional update and
   rollback on a fresh Mac. [Apple's notarization guidance](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)
   is the release dependency. Bundled hashes detect drift; they do not authenticate
   a publisher. Preserve the current local stop/privacy controls and make the
   required OS permissions understandable. No bypass of OS-owned authentication.
3. **One companion service:** both local desktop and cloud frontends should attach
   to the same authenticated executor/coordination, avoiding two competing
   runtimes. The current installed service already supplies this architecture;
   finish its consumer packaging rather than inventing another agent framework.
4. **Independent operational hosting:** the present connection uses a schema in
   a business application's free database. Separate failure domains, establish
   headroom/backups/readiness/alerts and load-test before external users. At the
   current 750 ms empty-queue polling interval, one continuously idle online
   computer can cause roughly 80 SQL poll checks/minute. The recent write fix
   avoids redundant updates; it does not remove read amplification. Measure then
   qualify notification/adaptive polling instead of claiming commercial scale.
5. **Real environmental acceptance:** fresh quarantined download, new Mac with
   no developer tools, permission/lock/lid/sleep/network recovery, actual Windows
   installation when that computer is working, and a sustained multi-client soak.
   The Mac cannot execute while asleep or powered off. Unit counts cannot certify
   wake reliability, an upstream provider or the 100-task benchmark.

Founder labels, the legacy state path and fixed-Mac compatibility remain to be
hidden behind account-specific setup. Keep them compatible for this owner while
removing them from a future public user's critical path. Billing, marketing,
framework migrations, extra model subscriptions and enterprise administration
are unnecessary prerequisites to this foundation.

## Evidence and final verification

Private raw logs, original red runs, source hashes, artifact readback and cleanup
proof are under `~/Documents/PC-Commercial-Evidence-20261019/`. The machine-readable
summary is [commercial-foundation.json](evidence/2026-10-19/commercial-foundation.json).
No installed release, production business data, permission selection, main branch or remote
Git branch was changed. This work leaves G2/G3/FS-9 and personal/commercial
qualification gates at their existing evidence levels; Office research and its
all-fifty request denominator remain in their separate worktree, untouched.

Newly executed complete suites: **agent 586 total, 573 passed, 13 Windows-only
skips; cloud 69 total, 60 passed, 9 hosted-live skips; zero failures/cancellations**.
These suites include 14 new companion/package entries and 17 new cloud entries,
including parent/subtest counts. Eight full-path PostgreSQL experiment entries
pass. Native Accessibility, system-dialog and Control builds succeed locally;
source syntax, pinned dependencies and roadmap integrity pass. The latter
retains 61 workstreams and 1,169 original fragments. None of these counts proves
that public onboarding, broad Windows parity or the 100-task benchmark is complete.

### Retained code checkpoint and freshly reopened artifact

- Code commit: `bbafc227f17908068b7f042844541b9e8729df17`, parent/base
  `eab0aa307ae568cc4ea0e7014c90ac618a2512b5`.
- Branch: `research/commercial-foundation-20261019`; worktree:
  `/Users/komlankouhikocrecyolympe/Documents/PC-Commercial-Foundation-20261019`.
- Development archive: `~/Documents/PC-Commercial-Evidence-20261019/PersonalCommands-darwin-arm64-development-bbafc22.tar.gz`
  (42,355,086 bytes), SHA-256:
  `ac2a2c847684ecfaef55bd202852e0aea1b2bbcbf839775602b76e326b9ac05a`.
- Exact clean-source build; package tree digest:
  `0b6b75d4e6f272a5e1b0d3f3bf858f69dd0c761f87878c7f8645e94314b03e38`.
- Independent Python archive observer checked **1,498 regular file hashes**,
  matched **99 shipped source files directly to Git**, compared bundled Node,
  license and native helpers to their inputs, then reopened help/doctor/config
  with only system tools on PATH.
- The extracted package's actual authenticated runtime appended a frozen nonce
  to an owned file. It restarted and replayed the task journal. An outside
  observer read the actual file and found the nonce **once**. This is observed
  behavior of that fixture, not a universal exactly-once guarantee. This package
  test uses an owned announce stub; the separate whole HTTPS/PostgreSQL path
  supplies transport/queue acceptance.
- Twenty-one logged owned fixture/state/extraction paths were independently absent
  after cleanup. No disposable extraction directories remain. The retained
  development archive, unpacked development directory and red/green evidence are
  deliberately preserved for review.

The artifact observer's initial Python-version mismatch and its inconsistent
`/var` versus `/private/var` fixture target are retained as red observer logs.
The latter correctly failed the existing lexical root boundary. Its target was
aligned to the independently declared canonical fixture directory; no runtime
path restriction was weakened. General custom-root alias acceptance was not
qualified by this experiment.

Any following evidence commit changes only documentation. The artifact remains
bound to the code checkpoint above. Existing-installation migration, including
legacy task/routine principal namespaces, remains unqualified; this archive does
not migrate or replace the installed service.

Final read-only installed observation at `2026-10-19T17:29:14.822Z`: healthy,
Full Control, no active stop/safety hold, same PID `63070` and original release
`1b2e906ebdbec3761d1dacebd904223792210472`. This verifies preservation of that
installation, not installation of the new research checkpoint.
