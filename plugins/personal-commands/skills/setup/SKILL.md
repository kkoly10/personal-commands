---
name: personal-commands-setup
description: Verify the user's existing Personal Commands connection and learn the local Full/Restricted mode without requesting credentials.
---

# Personal Commands setup

1. Locate the existing Personal Commands integration. Read its health and, when available, `devices.list`. Do not invent endpoint URLs, credentials or successful installation results.
2. For a requested Mac or Windows computer, select that exact device and inspect its advertised capabilities. The legacy connection's original tools target the Mac; Windows operations require explicit device routing. A bound-device connection already selects its computer.
3. Report connection, device availability, effective mode and installed release separately. If a device is offline, retain its identity and diagnose that path; do not silently substitute another computer.
4. When hub metadata is stale, use the advertised `agent.capabilities` refresh action. When ChatGPT tool definitions are stale, use connection Refresh in ChatGPT settings. These actions do not install an agent release.
5. Respect the effective Full/Restricted mode, privacy and emergency stop. On an existing owner connection, the owner's explicit request authorizes its in-scope work. Personal Commands Control, including Reconnect, is available through the same authorized UI tools as other applications; do not impose a second local-owner confirmation merely for this panel. Launching it does not change modes. Change a setting only when the owner actually requests that change, using the available authorized contract and verifying the result.
6. If Reconnect interrupts the call, retain the device and original request identifier, reconcile the receipt, then inspect fresh health/policy before retrying. An old runtime returning `LOCAL_OWNER_CONSENT_REQUIRED` needs a source/runtime correction; refreshing plugin instructions alone cannot remove a native or runtime guard. Preserve the authenticated actor, current ownership, explicit Stop/private state and actual OS privilege requirements.

A private plugin update distributes its bundled skills/metadata. Cloud deployment updates the shared connection service. Computer capabilities come from each installed runtime; another computer inherits them only when it installs that release. Development companion archives are not a signed public installer or an automatic update channel.
