# Personal Commands: Mac and Windows devices

Owner-requested scope: enroll this Windows PC in Personal Commands, retain the
working Mac, switch explicitly between devices, and recover connections.

## Architecture and limits

The existing OpenAI Secure MCP Tunnel still terminates on the Mac. The new device
hub is a separate TLS service. Windows makes authenticated outbound long polls
to that hub and executes through the shared AgentRuntime. Commands and results
are not stored in the hub registry. Private Human, local stop, path restrictions,
output filtering, principal-specific process ownership and runtime policy remain
in the executor; the transport never claims to be a human actor.

This installation uses the owner's private LAN. **The Mac must remain online,
and Windows must be able to reach its private hostname/address.** This does not
provide independent worldwide access to Windows when the Mac is asleep or on a
different network. A private mesh network or separately deployed reachable hub
is a subsequent transport configuration; no public router port is opened here.
The TLS CA is explicitly pinned per enrollment; do not disable certificate
validation to work around changed certificates or names. Renew the hub
certificate and re-pair devices before its one-year expiry.

Research: [OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)
uses an outbound customer-run client; [Node HTTPS](https://nodejs.org/api/https.html)
provides verified TLS; [Windows ProtectedData](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.protecteddata)
protects credentials for the signed-in Windows user; [Scheduled Tasks settings](https://learn.microsoft.com/en-us/powershell/module/scheduledtasks/new-scheduledtasksettingsset)
support restart, logon startup, battery operation and single-instance behavior.

## Add a Windows computer

1. On the Mac, configure the hub once with `node agent/scripts/setup-device-hub.mjs`
   and supervise `node agent/scripts/device-hub.mjs` with the supplied LaunchAgent
   installer. Keep the existing MCP tunnel and Mac runtime.
2. On Windows, run `node agent/scripts/prepare-device.mjs`. Transfer only
   `.personal-commands-device/pairing-public.pem` to the Mac.
3. On the Mac, run `node agent/scripts/invite-device.mjs "Windows PC"
   https://<private-mac-host>:8791 invitation.pcdevice <recipient-public.pem>`.
   Transfer the encrypted invitation file back to Windows within five minutes.
   The invitation can enroll only one Windows device and cannot be replayed.
4. On Windows, run `node agent/scripts/pair-device.mjs invitation.pcdevice`.
   The connection credential is sealed with DPAPI CurrentUser. The invitation
   and temporary pairing private key are removed after successful pairing.
5. Run `agent/scripts/install-windows-device.ps1`. It creates a per-user,
   limited-privilege logon task, installs pinned dependencies into a version
   directory under the real user home, and adds Personal Commands to the Desktop. The control window
   shows connection state, Private mode and Reconnect. Existing version
   directories are preserved for rollback. No administrator password is needed.
   AppData is deliberately avoided because MSIX file virtualization can hide
   installed files from Task Scheduler. A native Windows job object closes only
   the worker's process tree when its launcher stops or crashes.

To revoke a device, use the authenticated, loopback-only `/admin/revoke` route
with its exact ID. Revocation persists across hub restarts. It blocks new work
and result delivery; it cannot undo an action already executed. Remove the
Windows scheduled task and DPAPI file to unpair locally. Re-enrollment creates
a new identity and credential. The hub admin credential stays on the Mac.

## Switch computers in ChatGPT

Refresh the Personal Commands plugin's discovered tools after the Mac update.
Use `devices.list`, then `devices.select` with the desired ID. Use
`devices.capabilities` for schemas and `devices.call` with that exact ID, tool
and arguments. Each response identifies the executing computer. Original
non-device tools retain their Mac target, so no mutable global selection can
redirect another chat. Selection is an explicit target handle, not a global
default. Unavailable and offline devices fail without fallback.

Windows exposes the shared file, Git, process, download and system tools plus a
native `screen.capture` provider. Mac-specific UI, Mail, FaceTime, Keychain and
app-management commands remain unavailable. The Windows agent starts in
Developer mode: arbitrary host shell and Full activation are not silently
enabled. Existing allowlisted interpreters still carry the owner's OS authority;
this is not a sandbox. Screen capture requires an unlocked Default desktop and
does not promise per-window secret redaction. Private mode blocks AI output.

## Reliability and failure semantics

Long polls refresh presence, expire at 20 seconds and retry with bounded
exponential backoff and jitter. A logon task restarts failed Windows agents;
launchd restarts the hub. Only one runtime owns a device's authority mutex.
Presence becomes offline after 45 seconds without a poll. Calls are bounded to
55 seconds, eight pending calls per device and 64 overall. Large input/results
are rejected. No reconnect path replays a delivered command. Timeouts after
dispatch return `outcome: unknown`; inspect the actual effect before retrying.
Hub restart drops commands instead of replaying them. Enrolled identities and
revocations persist atomically; corrupt registry state prevents startup.

Network sleep/resume and process restart can recover; a powered-off computer
cannot execute. Reboot acceptance requires the owner to sign in again. Test
counts alone do not prove reboot, cross-network or upstream OpenAI availability.

## Acceptance

Focused tests cover real HTTPS enrollment/dispatch, invalid CA/token,
one-use/expired invitations, device/session-bound result delivery, revocation,
offline targets, stale presence, queue limits, privacy denial, uncertain upload
and explicit MCP routing. Live installation evidence is recorded separately.
The existing suite contains Mac-specific test-path assumptions and cannot be
reported as fully passing on Windows; run the full suite on the Mac too.
