# Personal Commands — Standalone Product Commercialization Plan

> **Scope correction — October 30, 2026:** This is for Personal Commands Personal, not Kocre IT's managed-service business. See [the shared core/two-path product architecture](docs/PRODUCT-ARCHITECTURE-TWO-PATHS.md). Existing G5/G6 validation gates and historical evidence remain preserved.

> **Roadmap authority — 2026-10-15:** Commercial hypotheses remain deferred until G5 personal utility and G6 review gates. No feature in this document is a current billing/admin build instruction. See [current gates](docs/ROADMAP-REALIGNMENT-2026-10-15.md) and [status](docs/ROADMAP-STATUS.json).

## Thesis

The commercial opportunity is not "another remote desktop" and not "another MCP server."

The differentiated product is:

> Your computer, controllable by you, a built-in local AI or an optional external model, with no mandatory ChatGPT/Claude subscription. Manual and deterministic work remains possible without inference.

## Competitive frame

Personal Commands sits between three product categories:

1. Remote desktop products — strong human remote access.
2. Remote MCP/computer agents — strong AI access to files/terminal.
3. AI support agents — AI-assisted troubleshooting and automation.

The product must win on the **integration of these modes**, not on having a longer checklist.

## Initial customer wedge

Do not launch as enterprise remote support first.

Best initial users:
- technical founders
- developers
- AI power users
- solo operators
- people managing a home/office Mac remotely
- users who want AI automation but need human-only privacy sessions

These users tolerate an advanced product and can explain missing workflows quickly.

## Commercial value propositions

### 1. Private remote access without AI
"Use your own computer from anywhere even when you do not want an AI model involved."

### 2. Built-in local AI on supported hardware
"Use natural-language computer commands through a downloadable open-weight model without a required paid AI account." Hardware requirements, inference quality and manual fallback must be explicit.

### 3. Human takeover / AI takeover
"Watch the AI work, take over instantly, then hand the task back."

### 4. One computer state
No separate cloud VM. AI and human operate the user's actual machine and applications.

### 5. Optional connected AI
Users may connect their preferred external models or clients, with provider-specific fees and context-sharing choices. A paid API is **not** required for supported local inference.

### 6. Local-first privacy
Private Human mode has technical enforcement at the device.

## Packaging hypothesis

### Free / Personal Local (packaging hypothesis)
- local/LAN viewer
- local files/terminal and supported deterministic routines
- optional built-in local open-weight inference on qualifying hardware without an external AI account
- no cloud relay
- one device

### Personal (packaging hypothesis)
- cloud connection
- multiple personal devices
- remote viewer
- remote files/terminal
- private human sessions
- built-in local inference remains available on supported owned machines; remote relay and bandwidth still have operating costs

### AI Pro (packaging hypothesis)
- everything in Personal
- advanced external AI/MCP connectors (optional)
- human/AI takeover and richer workflows
- automation engine
- advanced app integrations
- no requirement to buy an external model subscription to use qualifying local AI

### Self-Hosted / Business
Later:
- private relay
- own TURN
- teams/RBAC
- SSO
- audit controls

Do not lock pricing until real bandwidth, relay percentage and support burden are measured.

## Commercialization gates

### Gate A — Personal utility
Founder uses the product repeatedly for real tasks.

### Gate B — Remote reliability
Remote screen/input is reliable enough to replace a normal remote desktop for the founder.

### Gate C — AI collaboration and locally available inference
Human takeover / AI takeover works predictably. On supported hardware, downloaded local inference completes representative tool-driven tasks without a compulsory external AI account; measure quality, wrong-target rate, latency and manual fallback. No unverified frontier-model parity claims.

### Gate D — Installer quality
A non-developer can install/update/recover without terminal knowledge.

### Gate E — Security review
External review of remote-access, update, credential, cloud-auth and privacy boundaries.

### Gate F — Paid pilot
5–20 technically sophisticated external users.

### Gate G — Public launch
Only after telemetry shows acceptable:
- session success rate
- direct-vs-relay ratio
- median latency
- crash/reconnect rate
- support tickets per active device

## Commercial risks

### Remote desktop is a mature category
Do not compete on basic screen sharing alone.

### AI remote support is converging
Large remote-access vendors can add AI. The moat must be user-controlled session modes, model independence, local-first design, semantic computer APIs and human/AI handoff quality.

### Security trust is existential
One serious remote-access or updater incident can destroy the brand.

### Platform permissions are painful
macOS and Windows permission/onboarding quality becomes part of the product.

### Relay bandwidth can dominate margins
Measure TURN/relay usage before setting flat unlimited pricing.

### Support load can be high
Remote access fails for environment-specific reasons: NAT, enterprise networks, OS permissions, firewalls, sleep, updates.

## Defensibility direction

Strongest potential moat:
- unified human + AI session state;
- granular AI privacy modes enforced locally;
- semantic computer control APIs;
- app-specific local integrations;
- model/provider independence;
- automation workflows built on the same local agent;
- user-owned/self-hostable path later.

Weak moat:
- screen sharing alone;
- generic chatbot;
- generic MCP filesystem/terminal;
- generic "AI can click your screen."

## Go-to-market sequence

1. Founder-only daily usage.
2. Invite technical friends / founders.
3. Publish demos of:
   - private human session;
   - AI solving a task while user watches;
   - user takes over;
   - hand back to AI.
4. Paid technical-user pilot.
5. Only then consider broader consumer messaging.

## Positioning candidates

Primary:
**Your computer, accessible anywhere — by you or AI.**

Privacy variant:
**Remote access when you want privacy. AI assistance when you want help.**

Power-user variant:
**One computer. Human control, AI control, automation.**
