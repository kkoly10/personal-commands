---
name: personal-commands-setup
description: Verify the user's existing Personal Commands connection and learn the local Full/Restricted mode without requesting credentials.
---

# Personal Commands setup

1. Locate the existing Personal Commands integration. Read its health and, when available, `devices.list`. Do not invent endpoint URLs, credentials or successful installation results.
2. For a requested Mac or Windows computer, select that exact device and inspect its advertised capabilities. The legacy connection's original tools target the Mac; Windows operations require explicit device routing. A bound-device connection already selects its computer.
3. Report connection, device availability, effective mode and installed release separately. If a device is offline, retain its identity and diagnose that path; do not silently substitute another computer.
4. When hub metadata is stale, use the advertised `agent.capabilities` refresh action. When ChatGPT tool definitions are stale, use connection Refresh in ChatGPT settings. These actions do not install an agent release.
5. Respect existing Full/Restricted mode, privacy and the human emergency stop. Full Control is selected in the local control panel by the owner. Do not create another approval step for routine operations already authorized by the active policy.

A private plugin update distributes its bundled skills/metadata. Cloud deployment updates the shared connection service. Computer capabilities come from each installed runtime; another computer inherits them only when it installs that release. Development companion archives are not a signed public installer or an automatic update channel.
