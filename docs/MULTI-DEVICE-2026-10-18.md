# Personal Commands: Mac and Windows devices

Current architecture, superseding the earlier LAN prototype. Scope: SCOPE-017 and SCOPE-018. The owner's current Windows PC and existing Mac connect outbound to an independent Vercel/Supabase service. Neither computer hosts the other computer's connection.

## Current acceptance state

The Mac restart test exposed a lazy worker-start defect after its old ingress was retired. Its cloud connection is currently offline. The permanent startup fix passes source regression, but needs a local recovery action before installation and physical restart verification. The bound download tool also returned DEVICE_OFFLINE. Windows remains installed and connected. Recovery helper: /setup/Recover%20Mac.command .

## Connection

Production: https://personal-commands-connection.vercel.app . Two Vercel Daemon instances run the official pinned OpenAI tunnel client against the same shared-state HTTP MCP backend. The original Mac-hosted tunnel is retired. These are equivalent cloud replicas, never separate computer runtimes sharing a tunnel identity. Vercel Daemons are public beta; this dependency is not a production SLA claim.

The owner chose Vercel team komlan-kouhikos-projects and existing Supabase rental project gotyqamdmjxadntkvhkk. Personal Commands uses only its dedicated pc_connection schema and prefixed RPC. The 128 existing public rental tables remain unchanged. No rental service-role key is distributed to this application or its installers.

## Add and update Windows

Ask devices.add for a win32 invitation. Open its setupUrl on the computer being added. Download and extract the setup folder, then open Start Personal Commands.cmd. The setup installs a verified official Node runtime, pinned application dependencies and compiled native Windows providers under the actual user home. It creates an interactive user logon task and Desktop control shortcut. No Git checkout, administrator password or per-command approval is required.

Invitations last 24 hours and enroll once. Setup keeps the invitation until successful connection, so failed dependency downloads can be retried. An update preserves the existing sealed device identity. New release files and native helpers are prepared before switching the running service. A failed activation restores the previous scheduled task. Old release directories remain available. Concurrent installation attempts are serialized; partially extracted runtimes are rebuilt from a verified download.

Credentials are sealed with DPAPI for the signed-in Windows user. The control shortcut shows connection status, reconnect and Private mode. Files live under ~/PersonalCommands and ~/.personal-commands-device because packaged desktop app AppData virtualization was demonstrated to hide files from Task Scheduler.

The existing Mac is migrated with an immutable device overlay that preserves its installed native executor and Full selection. A new-Mac consumer installer is still incomplete; the setup page reports this instead of pretending a Windows package installs on macOS.

## Switch computers

Refresh Personal Commands metadata at ChatGPT Plugins after the server update, then start a new chat if the existing chat retains its old tool list. Use devices.list, devices.select and devices.capabilities. Every devices.call includes the explicit deviceId and a tool from that computer's current catalog. Selection returns a handle, never a mutable global default. Offline devices never fall back to a different computer. Original non-device tools retain the fixed Mac target for compatibility.

The cloud publishes 128 tools, including six device operations. Windows currently announces 87 supported capabilities. It supports native app/window discovery, focus, semantic UI reads and actions, text/keys, pointer clicks/drag/scroll, clipboard, screen capture, process/terminal work, filesystem, Git, downloads and system/application inventory. Mac-only Mail, FaceTime and Keychain operations are not falsely advertised as native Windows features. Edge and Chrome have dedicated browser providers for URL/title/tab discovery, navigation and exact tab switching in persistent Personal Commands profiles. Native form filling, keyboard input and submission were verified through the actual cloud route.

## Recovery and receipts

Device presence is durable and expires after missed heartbeats. Long polls reconnect with bounded exponential backoff and jitter. While a command runs, separate heartbeats keep its presence live. The Windows launcher supervises worker crashes; its job object owns the worker before its first instruction and closes owned descendants on stop. Per-command kernel jobs also contain detached descendants without affecting unrelated applications.

Persistent queue claims are atomic. A replacement session invalidates old in-flight delivery and fences old polls. Dispatched commands never return to the queue. A stable UUID requestId reconciles repeated identical submissions for 24 hours; a different payload with that ID conflicts. After about 55 seconds the API returns pending with a request ID while the computer continues. devices.receipt reads completion without executing again. Lost results and worker replacement report uncertainty, not fabricated success.

The queue is bounded to eight requests per device. Queued work expires if not dispatched. Execution deadlines follow requested tool timeouts within the runtime's maximum. Results are bounded for Vercel response limits; completed request arguments are cleared and receipts expire after 24 hours. A powered-off computer cannot execute. Desktop control requires a signed-in, unlocked session.

## Verification and remaining acceptance

See docs/evidence/2026-10-18/cloud-device-live.json and the related receipts. Live checks include actual cloud database concurrency and session fencing, two physical devices, Windows native semantic UI effects, Unicode shell/input, owned descendant cleanup, Mac Full persistence, a downloaded Windows bootstrap/update and a command lasting beyond the API response window. The actual bound Personal Commands tool has succeeded through cloud-hosted tunnel replicas after the Mac ingress was stopped.

The full Mac suite passes with Windows-only cases skipped. The original whole-suite Windows run has Mac-specific failures and is not claimed green. Remaining gates include current-chat metadata refresh, physical reboot/sign-in, cross-network soak, new-Mac consumer installation and dedicated Windows browser acceptance. These are explicit gaps in commercial certification, not new product approval features.

Sources: [OpenAI redundant HTTP ingress](https://github.com/openai/tunnel-client/blob/master/docs/enterprise-customer-onboarding.md), [Vercel Daemons](https://vercel.com/docs/daemons), [ChatGPT metadata refresh](https://developers.openai.com/plugins/deploy/connect-chatgpt).
