# MeshCentral human portal fallback — isolated source checkpoint

This is a narrow follow-up to REMOTE-03 and the existing Personal Commands web workspace. It does not install a native agent, change the MeshCentral server, change owner controls, or claim that an AI can drive the provider's desktop stream.

## Observed boundary

`PC_REMOTE_CONTROL_CONFIG` currently holds an explicit Personal Commands device UUID to Mesh node ID map. It contained two Windows mappings in the existing integration. A new Personal Commands computer with no map entry received `not_enrolled` and no way to reach MeshCentral from that web page, even if the owner had already enrolled that computer in the separate MeshCentral account. A device's Personal Commands heartbeat cannot prove that its Mesh agent is online.

At the read-only live check on 2026-10-26, the owner's MeshCentral browser showed two nodes. The Windows 11 node had a connected Mesh agent. Its Desktop viewer reached a live screen with a displayed connected state, then the viewer was disconnected without sending remote input. The Windows 10 node's Mesh agent was disconnected, and its Desktop Connect control was disabled. Thus the separate human viewer path worked on Windows 11 at that time; it did not recover Windows 10 or prove administrator control.

## Correction

The authenticated remote-control status now includes the configured MeshCentral root portal URL for both mapped and unmapped computers. For an unmapped computer it still returns `not_enrolled`, `launchable:false`, and **no exact node URL**. The PWA offers a separately labeled “Browse computers in MeshCentral” link. The owner signs in to MeshCentral and selects/verifies the computer there. This is a manual provider handoff, not automatic identity binding.

The PWA accepts only a credential-free canonical HTTPS root portal URL, opens it as a separate no-referrer tab, and labels the provider's separate access controls. A same-device, same-browser portal survives a transient hub recheck or outage; a provider mapping response, authoritative 4xx, account change, device change, or removed device clears stale state. No portal URL is saved to persistent browser storage. The existing exact-device link and disabled-until-qualified iframe behavior remain unchanged.

The alternative considered was matching Mesh nodes by hostname or making any visible Mesh node an AI target. Those properties do not authenticate a Personal Commands device UUID to a Mesh node and could select the wrong computer. Exact automatic mapping still needs independently verifiable enrollment that remains usable while the Personal Commands worker is down.

## Verification and limits

On the original main base, the complete local cloud suite passed **364/376**, with 12 explicit platform skips and zero failures. After rebasing onto main `a2bd81a`, the first complete run had one unrelated PostgreSQL companion test return `SYNTHETIC_PG_ERROR`; its underlying SQL error was not retained by that test, so its cause is unknown. That test then passed **9/9** alone and the second complete suite passed **368/380**, with 12 platform skips and zero failures. No application source was changed to make it pass. The immutable generated release is `bd4858b3620a9072e21a`; its app/model bytes equal the edited source. The source/test and log hashes are in [the evidence record](evidence/2026-10-26/mesh-human-portal-fallback/acceptance.json). Native tests were not run because this change touches only the cloud status/PWA path.

This source checkpoint has not been deployed. Production availability requires a merge and PWA deployment followed by an authenticated actual-browser check. The human MeshCentral viewer requires its separate Mesh agent, credentials and provider permissions. The Windows 10 Mesh node was offline at the observation, regardless of its Personal Commands heartbeat. The provider's live p=2 video stream is currently for the human MeshCentral page; `remote.desktop.observe/act` and `mesh.recovery.call` still depend on a running native Personal Commands worker. A worker-dead AI KVM/video bridge, exact automatic new-device mapping, unified Stop/Private revocation across MeshCentral, and protected administrator desktop behavior remain open.
