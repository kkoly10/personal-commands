# Browser worker development package

This prepares **B1** from the [accepted architecture](../../docs/BROWSER-RECON-AND-ARCHITECTURE-2026-10-22.md). It does not pass B1. The owner created a DigitalOcean account and Google sign-in was verified on October 22. Its team still requires a payment method to activate resource creation; no server was created by this flow. The worker image, provider lifecycle, actual chat resource, media relay and distributed recovery remain unqualified. See the [account checkpoint](../../docs/evidence/2026-10-22/browser-digitalocean-account.json).

The worker reuses the current device hub and its enrolled-device credentials. It advertises the nine managed browser tools plus health, rejects every other job, and performs an actual Chromium Unicode-input/capture canary before announcing readiness. Only semantic results and small receipts use the device queue. No frame stream, provider key or owner token enters it. The native viewer assets ship with the source package; they are not yet a chat resource.

## Build without paid resources

From a clean committed checkout:

```powershell
node agent/scripts/package-browser-worker.mjs
```

The private archive is written to ignored output/browser-worker/personal-commands-browser.tar.gz, with a SHA256 printed alongside its exact source commit. BROWSER-WORKER.json records every packaged file hash. Existing output is never overwritten. The archive contains agent/src, protocol, package/lock and the worker entry only: no .env, browser profiles, dependency folder, native executables, device credentials or Git data. Install dependencies with npm ci --ignore-scripts in agent after extraction; the lockfile is retained.

The separate Linux workflow exercises actual preinstalled Chrome with its sandbox retained, records its observed version, and uploads short-lived test/package evidence. A hosted runner is not a pinned production image or DigitalOcean media acceptance. Windows/Mac worker tests qualify portable behavior only.

## First DigitalOcean session

After account creation and billing setup, use one temporary Basic worker near US/Canada users, initially measuring 2 vCPU / 4 GiB. Verify the account's available region, current quoted hourly price and image ID before creation. The [development budget](../../docs/SELF-HOSTED-BROWSER-CAPACITY-2026-10-21.md) assumes short create/test/destroy sessions; no always-on server was ordered here. Power-off does not stop billing. [DigitalOcean creation](https://docs.digitalocean.com/products/droplets/how-to/create/), [billing](https://docs.digitalocean.com/products/droplets/details/pricing/).

Prepare a Linux image with supported Node and non-root Chromium, then record/freeze its actual Node/browser/package versions and image identity before using it as a repeatable image. The local baseline is Node 24.15.0; the CI also checks this version. [Official Node release](https://nodejs.org/en/blog/release/v24.15.0). A provider image is not claimed to exist by this source package. Keep the browser sandbox enabled; do not introduce no-sandbox flags to make an unqualified image appear ready.

Enroll the concrete worker through the **existing** one-use invitation/device transport, with platform linux, its exact browser-only catalog and a distinct label. Retain only that device's {url, deviceId, token} in a private connection file on the VM. Keep DigitalOcean and hub owner credentials on the control plane. Lost enrollment responses must be reconciled through the existing owner inventory; do not replay or reuse an uncertain invitation. Enrollment automation and immutable-image bootstrap remain pending the actual account test.

Run as the dedicated worker user, with explicit configuration for this new browser-only worker:

```sh
export AGENT_STATE_DIR=/var/lib/personal-commands-browser/runtime
export ACCESS_SCOPE=custom
export ALLOWED_ROOTS=/var/lib/personal-commands-browser/uploads
export AGENT_MODE=full
export POLICY_PROFILE=developer
export ENABLE_BROWSER_CONTROL=true
export PC_BROWSER_CONNECTION_FILE=/var/lib/personal-commands-browser/device/connection.json
cd /opt/personal-commands-browser/agent
node scripts/browser-worker.mjs
```

These settings apply to the new worker and do not change either personal computer's Full/privacy controls. Create those directories with ownership for the worker user before starting it. The entry is Linux-only, never prints its device token, and closes its owned browsers on SIGTERM/SIGINT. The loopback canary proves actual page input/capture for that worker start; presence and provider active state do not prove website success.

## Remaining deployment acceptance

- Provision intents, uncertain create/delete reconciliation, retained profiles and actual deletion/inventory readback are not implemented by the source packager.
- Actual n.eko/WebRTC/WSS, exact origins/certificates, same-page human input, Take control/Return to agent and ChatGPT/Claude/mobile acceptance remain B1/B3 work. Neko must be view-only with all input going through PC's controller. [Membership fields](https://neko.m1k1o.net/docs/v3/configuration/authentication), [network configuration](https://neko.m1k1o.net/docs/v3/configuration/webrtc).
- Distributed generation leases, a verified scheduler, account/profile restoration and both-laptops-offline recovery remain B2. This worker never silently substitutes for a disconnected laptop.
- Original full-stack preview/API/database and whole-desktop gates remain B4/B5. A browser-only worker does not provide arbitrary host shell or native Mac/Windows desktop parity.

Before deleting a development VM, reconcile active effects/control, close Chromium, verify any retained profile/artifact save and inspect the provider's final inventory. Storage and snapshots bill separately. No hard dollar cap or commercial capacity claim follows from a successful small fixture.
