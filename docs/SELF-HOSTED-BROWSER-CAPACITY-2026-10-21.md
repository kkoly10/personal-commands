# Self-hosted browsers and desktop streaming: US/Canada hosting decision

October 21, 2026. SCOPE-025 design supplement. Owner selected self-hosting and
identified the first audience as mostly the US and Canada. This supersedes the
earlier managed-browser preference in the [browser architecture](INTERACTIVE-BROWSER-ARCHITECTURE-2026-10-21.md).
Research and calculated budgets only: no server was purchased, no stream was
benchmarked, and BROWSE-00..08 remain planned.

## Decision

**Budget revision: development must fit under $20/month in new hosting.**
The earlier $103.59 dedicated-CPU recommendation was oversized for development
with no clients. Start with local development on existing computers, then one
**Hetzner CX33 in Germany or Finland**, subject to stock: 4 shared vCPUs,
8 GB RAM, 80 GB NVMe and 20 TB transfer, **$9.99 + $0.60 IPv4 = $10.59/month**
before tax and extras. Target one lightly loaded interactive cloud browser
session initially; actual capacity and responsiveness remain unmeasured.
[Cost-optimized specifications](https://www.hetzner.com/cloud/cost-optimized/),
[public website price feed](https://www.hetzner.com/_resources/app/data/app/live_data_prices.json),
[dated budget evidence](evidence/2026-10-21/self-hosted-browser-development-budget.json).

Europe is a cost/latency tradeoff for feature development; it does not qualify
US/Canada response times. The published US CPX11 price is $20.49 before IPv4,
already over this budget; do not substitute old US pricing from tutorials.
For a North American alternative, DigitalOcean lists a $12/month Basic VM
with 1 shared vCPU and 2 GiB RAM. It could host development signaling/relay
with existing computers doing the heavier work; a full streamed browser on
that small machine needs separate qualification.
[US price adjustment](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/),
[DigitalOcean Basic pricing](https://www.digitalocean.com/pricing/droplets).

Co-locate the development browser, PC adapter and test relay on the single VM;
use existing control-plane services rather than purchasing a new database,
load balancer or Kubernetes cluster. Keep optional recording off, pause
unwatched encoding and account for model/API use separately. A continuous
specialized agent's model spend is not included in the hosting figure.

For later US/Canada production qualification, evaluate **Hetzner Ashburn** and
DigitalOcean if Toronto placement or measured per-node network performance
makes it a better fit. Dedicated CPU and redundant workers are later capacity
choices, not prerequisites for building the feature. Keep one provider
initially; choose production session limits from live measurements.

Ashburn is an initial East/Central North America choice, not a measured winner
for every customer. Measure routes from US East, Central, West, Toronto,
Montreal and Vancouver. Add Hillsboro when western demand justifies it.
Hetzner lists Ashburn and Hillsboro but no Canadian location; DigitalOcean
lists Toronto and US regions including New York and San Francisco.
[Hetzner locations](https://docs.hetzner.com/cloud/general/locations/),
[DigitalOcean regions](https://docs.digitalocean.com/platform/regional-availability/).

Hetzner's advantage here is inexpensive excess transfer. DigitalOcean includes
more transfer in the examples below and publishes higher VM network limits.
Neither fact establishes real latency, encoder capacity or service reliability.
Do not place North American interactive sessions in Europe just to obtain a
larger included traffic allowance.

## Current price comparison

Observed October 21, 2026; USD before tax. Compare dedicated CPU to dedicated
CPU, with vendor RAM/disk units retained. Prices and regional stock must be
checked again at deployment. An active catalog entry is not reserved capacity.

| US worker example | Dedicated vCPU / RAM / disk | Included outbound transfer | Monthly compute and one public IPv4 |
| --- | --- | --- | --- |
| Hetzner CCX23 | 4 / 16 GB / 160 GB | 2 TB | $102.99 + $0.60 = **$103.59** |
| Hetzner CCX33 | 8 / 32 GB / 240 GB | 3 TB | $165.99 + $0.60 = **$166.59** |
| DigitalOcean bundled General Purpose | 4 / 16 GiB / 50 GiB | 5,000 GiB | **$126** |
| DigitalOcean bundled General Purpose | 8 / 32 GiB / 100 GiB | 6,000 GiB | **$252** |

Sources: [Hetzner plan specifications](https://www.hetzner.com/cloud/general-purpose/)
and its public website price API, [CCX23](https://website-price-api.hetzner.com/api/v1/products/CLOUD_116),
[CCX33](https://website-price-api.hetzner.com/api/v1/products/CLOUD_117),
[IPv4](https://website-price-api.hetzner.com/api/v1/products/CLOUD_21);
[DigitalOcean pricing](https://www.digitalocean.com/pricing/droplets).
The website's HTML maps those product IDs to the named plans. The API was read
directly with PowerShell because the research fetcher did not expose its JSON.
Selected original values and retrieval time are saved in the
[price and calculation evidence](evidence/2026-10-21/self-hosted-browser-hosting-research.json).

Hetzner US/EU excess transfer is **$1.20 per TB** in the current public USD
rate data. DigitalOcean Droplet excess transfer is **$0.01 per GiB**. Thus an
additional **10 decimal TB beyond an applicable allowance** costs about
**$12 versus $93.13**. This is an overage comparison, not a complete fleet bill.
[Hetzner traffic rate](https://website-price-api.hetzner.com/api/v1/products/CLOUD_66),
[Hetzner billing](https://docs.hetzner.com/cloud/billing/faq/),
[DigitalOcean bandwidth billing](https://docs.digitalocean.com/platform/billing/bandwidth/).

DigitalOcean pools Droplet allowance across the team and accrues it with uptime;
new short-lived workers do not each receive an entire month's allowance. Check
the full fleet allowance before calculating an overage. Hetzner bills outgoing
overage in 100 MB increments; its generic website rate field is named `hourly`,
but traffic is a volume charge, not an hourly TB subscription. US CCX plans do
not inherit Europe's advertised 20+ TB allowance.

For later production comparison only, two CCX23 workers with IPv4 have a
**$207.18/month compute baseline**; two of
the 4-vCPU DigitalOcean examples cost **$252/month**. Add relay capacity,
storage/checkpoints, backups, outgoing transfer, existing hub/database, model
usage and operations. These two-worker examples do not establish a customer
count. Stopping a browser container does not delete its billable VM.

## Network capacity is separate from monthly transfer

Hetzner documents a shared physical 10 Gbit uplink, no Cloud bandwidth
guarantee, and approximately **300–500 Mbit/s** expected per instance. CCX
dedicated CPU does not mean a dedicated network port. Dedicated *root servers*
have different traffic/network terms; do not apply them to Cloud VMs.
[Cloud network FAQ](https://docs.hetzner.com/cloud/technical-details/faq/),
[root versus Cloud traffic](https://docs.hetzner.com/robot/general/traffic/).

DigitalOcean's existing Droplet limits distinguish Premium CPU plans (10 Gbit/s)
from other non-GPU plans (2 Gbit/s). New v5 configurations have different
network scaling and billing. These are published ceilings, not throughput
guarantees; qualify the exact SKU. Do not combine a bundled monthly price with
a different v5 configuration's network figure.
[Droplet limits](https://docs.digitalocean.com/products/droplets/details/limits/),
[plan families](https://docs.digitalocean.com/products/droplets/concepts/choosing-a-plan/).

Our initial adaptive-quality **test budgets**, not measured codec requirements:

| Viewing profile | Video payload budget | Suggested use |
| --- | --- | --- |
| Economy | 1–2 Mbit/s | Reduced resolution/frame rate on weak connections |
| Normal | 2–5 Mbit/s | Readable 1080p browser/developer work, roughly 20–30 fps |
| High motion | 5–10 Mbit/s | Video-heavy pages or higher frame rate |
| High resolution | 10–25 Mbit/s | 1440p/4K experiments; validate text quality and motion |

Content, encoder, codec, frame rate and resolution change the result. Microsoft's
[remote-desktop guidance](https://learn.microsoft.com/en-us/azure/virtual-desktop/rdp-bandwidth)
also recommends workload measurement; its RDP figures are not Personal Commands
WebRTC benchmarks. Static developer screens and video playback need separate tests.

For a planning average of **4 Mbit/s**, add a provisional **25% wire budget**
for protocol/audio/control/retransmission overhead. Real poor-network overhead
can be larger. Reserve additional fleet headroom; do not sell the entire link.

| Simultaneously watched sessions | Payload | With 25% wire budget | Measured aggregate capacity needed at 60% utilization |
| --- | --- | --- | --- |
| 20 | 80 Mbit/s | 100 Mbit/s | 167 Mbit/s |
| 100 | 400 Mbit/s | 500 Mbit/s | 834 Mbit/s, approximately 1 Gbit/s across the fleet |
| 1,000 | 4 Gbit/s | 5 Gbit/s | 8.34 Gbit/s, approximately 10 Gbit/s across the fleet |

These are network-only calculations. Browser RAM/CPU and software encoding may
limit each node first. Session admission must use the minimum tested capacity
across memory, CPU, encoder and network, with room for recovery. A large NIC
does not give a small VM hundreds of usable browsers.

Suggested customer connection test: approximately 10 Mbit/s available download
for a normal view, and 5–10 Mbit/s available upload from a locally streamed
computer. Adapt below that instead of rejecting the user. Prefer under 80 ms
RTT to the executor; test degraded paths through 150 ms, jitter and loss.
These are product targets to validate, not a guarantee about a provider route.

## Monthly usage model

Decimal **GB/hour = Mbit/s × 0.45**. At 4 Mbit/s this is 1.8 GB/hour, or
**2.25 GB per watched hour** with the provisional 25% wire budget.

| Customers, each watching 100 hours/month | Calculated streamed transfer |
| --- | --- |
| 20 | 4.5 TB/month |
| 100 | 22.5 TB/month |
| 1,000 | 225 TB/month |

Customer count is not concurrency. Charge/capacity models need actual watched
hours, active browser hours and peak overlapping sessions separately. Unwatched
agent work can pause viewer encoding while browser execution continues.
Extra viewers multiply outgoing media. Website downloads, profile checkpoints,
recordings and cross-region recovery add other traffic and storage costs.
TB here is 10^12 bytes; GiB is 2^30 bytes.

## Runtime and network layout

Keep the existing Vercel/Supabase device hub as the control plane. Add a
separate Linux browser worker pool and media path; the current connector relay
is not a browser worker. A catalog, session lease and task receipt do not need
to carry live frames through the database or chat request.

**First streaming candidate: n.eko v3 + Chromium/CDP + the PC session adapter.**
n.eko supplies self-hosted interactive browser video/audio and human input;
PC still needs allocation, durable task/profile lifecycle, exact targets,
agent/human arbitration and chat-host integration. Run a separate browser
container/profile for each independent customer session. A shared n.eko room
is collaboration on one browser, not separate customer sessions.
[n.eko introduction](https://neko.m1k1o.net/docs/v3/introduction),
[source/license](https://github.com/m1k1o/neko).

Benchmark Selkies only if this first candidate fails. Its current architecture
defaults to WebCodecs over WebSockets, with WebRTC optional; its Mac/Windows
server work is planned. Neither Linux project replaces PC's native desktop
agents. Check licenses per reused component and pin tested image digests.
[Selkies design](https://github.com/selkies-project/selkies/blob/main/docs/design.md).

The user-facing surfaces remain **Local Browser, Cloud Browser and Remote
Desktop**. Browser execution has two modes (device/cloud); Remote Desktop
targets an existing computer. A cloud Chromium session does not restore an
offline Mac's uncommitted files, terminal processes or arbitrary applications.

| Media route | Transfer accounting consequence |
| --- | --- |
| Local computer directly to viewer | Our hub does not relay those media bytes; the local upload and viewer download still matter. |
| Local computer through TURN to viewer | Relay sends the media outbound; size the relay for forced-relay peak usage. |
| Cloud worker directly to viewer | Worker outbound uses its allowance, then applicable excess pricing. |
| Cloud worker through a separate public relay | Worker-to-relay and relay-to-viewer outbound may both be charged. A qualifying private/same-zone route can avoid the internal charge. |

TURN is needed when direct connectivity fails; deploy and test it rather than
assuming every browser/phone network permits peer-to-peer UDP.
[WebRTC TURN guidance](https://webrtc.org/getting-started/turn-server),
[coturn](https://github.com/coturn/coturn).
Use each provider's [Hetzner](https://docs.hetzner.com/cloud/billing/faq/) /
[DigitalOcean](https://docs.digitalocean.com/platform/billing/bandwidth/) network
rules for the actual path. TURN does not universally double a bill. An HTTP
load balancer is not automatically a TURN/media router.

## Adversarial design pass and revised acceptance

The initial cost-only design failed the following challenges. The revised plan
below resolves them in the design; the live evidence remains outstanding.

| Challenge | Required implementation/qualification |
| --- | --- |
| US allowance mistaken for European 20 TB | Region/SKU-specific price and traffic data; separate decimal/binary units. |
| Dedicated CPU mistaken for dedicated bandwidth | Measure aggregate encode-and-stream load on the exact VM. |
| One cheap VM called commercial reliability | Prototype may use one VM; before paid launch use at least two workers plus recoverable state and sufficient surviving capacity. Test relay failure separately. Two workers alone are not high availability. |
| Scaling down destroys active browser state | Stop new leases, drain sessions, reconcile checkpoints, then terminate. Provider CPU autoscaling is not session-aware draining. |
| All users share one streamed room/profile | Independent session/profile allocation; one authoritative PC writer lease, including native human takeover. |
| Chat panel blocks media/input or phone keyboard | BROWSE-00 must prove the actual ChatGPT/Claude host, iPhone input, CSP and media negotiation before fleet work. |
| Laptop disappears during a website write | Preserve BROWSE-07 effect reconciliation and source fencing. Resume a task, not a vanished browser process. |
| Relay failure strands every otherwise healthy browser | Force TURN-only/TCP/TLS paths, relay restart and ICE reconnection. Retain session identity and verify control arbitration after reconnect. |
| Fleet grows without a resource or cost model | Record watched/active hours, session density, encode CPU, peak network, transfer and cleanup. Admit only tested capacity; queue excess demand with visible progress. |

Post-change adversarial review also caught four estimation errors to avoid:
DigitalOcean transfer accrues with uptime; a published network ceiling is not
measured throughput; extra viewers and cross-provider relays can increase
egress; surviving workers need spare capacity for recoverable work after a
failure. These are now explicit above. No live failure test is claimed.

The first executable test should use 1, 2, 4 and 8 sessions per worker, stopping
when any resource or responsiveness target fails. Run at least a 24-hour
mixed-workload soak and a forced-worker-loss rehearsal before a launch decision.
The longer qualification and full-stack gates remain in the architecture.
Initial measurements must cover:

- Actual chat/phone interaction; text readability, typing/IME, scrolling,
  uploads/downloads, popups and exact small/large local window targeting.
- Static code/editor pages and high-motion pages separately; p50/p95/p99 input
  response, frame drops, encode CPU, memory, per-session traffic and cold start.
  Retain the architecture's p95 input-to-visible target under its stated test
  conditions; the capacity table does not demonstrate it.
- US/Canadian residential and cellular routes, UDP blocked, forced relay,
  constrained bandwidth and extra simultaneous viewers.
- Worker/relay restart, deploy/drain, profile restore, session expiry, chat
  disconnect, cancel, both laptops offline and unknown website write outcomes.

Commercial readiness comes from these results and ongoing operations. Choosing
a host, adding containers or saving this plan does not complete BROWSE-00..08.
