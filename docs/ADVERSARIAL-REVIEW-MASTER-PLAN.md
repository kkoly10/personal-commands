# Adversarial Review — Master Product + Commercial Plan

This pass attacks the full plan rather than assuming feature breadth equals differentiation.

## 1. "Human + AI remote control" is not automatically unique

Remote-access vendors are already adding AI-assisted and AI-executed troubleshooting, while remote MCP products already connect AI to real computers.

Implication:
- do not position the product merely as "TeamViewer + AI";
- differentiation must be the quality of local semantic control, user-controlled privacy modes, model independence, and seamless human/AI handoff.

## 2. Screen sharing is not a moat

Remote desktop is mature and highly optimized.

Implication:
- never commercialize based on screen streaming alone;
- use remote view as the human interface to a broader local agent;
- keep semantic files/terminal/browser/apps/automation as the higher-value layer.

## 3. The brand name may be too descriptive

"Personal Commands" has intuitive meaning but weak search distinctiveness and possible trademark limitations.

Implication:
- keep it as the working project name;
- before public launch perform formal trademark clearance and compare against a coined brand;
- secure the strongest available domains early only if inexpensive.

## 4. PWA may be insufficient as the final remote client

Mobile browser restrictions can degrade keyboard, pointer, clipboard, backgrounding, reconnection and low-latency interaction.

Implication:
- use PWA to validate the product quickly;
- create native iOS/desktop clients only when measured limitations justify them.

## 5. Cloud economics can fail if too much traffic relays

TURN/relay bandwidth can destroy margins under "unlimited" pricing.

Implication:
- instrument direct-vs-relay percentage and bytes relayed before setting pricing;
- prefer direct P2P;
- consider relay quotas/fair use only after usage data exists.

## 6. Remote-access security is existential

A remote-access product with an updater, credentials and terminal access has a larger blast radius than a normal SaaS.

Implication:
- code signing/notarization and secure updates are launch gates;
- external security review is required before public launch;
- private mode and credential claims must be verified, not marketed from intent.

## 7. Whole-computer autonomy can conflict with workplace policy

Users may try to access employer systems/data through a personal remote-control product.

Implication:
- product must not promise policy compliance;
- documentation should tell users to follow employer/device-management rules;
- enterprise deployment requires admin controls and explicit organizational approval.

## 8. Supporting every OS too early will stall the product

macOS, Windows and Linux have different capture, input, credential and permission models.

Implication:
- make the Mac product excellent first;
- build Windows only after the Mac experience proves daily value;
- Linux follows demand.

## 9. BYO-AI reduces lock-in but increases support matrix

Different model providers/MCP clients behave differently.

Implication:
- define a stable computer protocol independent of model vendors;
- officially support a small number of tested AI clients first;
- label other MCP clients experimental.

## 10. AI privacy toggle must survive in-flight work

A cosmetic AI-off toggle is insufficient if an AI process or stream is already running.

Implication:
- session/policy epochs and result-stream barriers remain mandatory;
- privacy claims depend on live adversarial verification.

## 11. Domain choice should not dictate the brand

Owning personalcommands.app does not solve a weak/trademark-conflicted brand, and losing personalcommands.com should not force a poor commercial identity.

Implication:
- domain and trademark clearance happen together before launch;
- if the .com is unavailable or expensive, evaluate a distinctive product name before committing to .app as the permanent brand.

## Decision after adversarial pass

Proceed with the architecture.

Do not commercialize yet.

The sequence remains:
1. finish v0.4 real-Mac validation;
2. build v0.5 local Human Remote;
3. prove remote personal use through a private network;
4. build human/AI handoff;
5. collect founder usage evidence;
6. then finalize commercial brand/domain and build public cloud onboarding.

The plan is strong if the product is treated as a local-first computer platform with optional AI. It becomes weak if it is reduced to either a remote desktop clone or a generic AI computer controller.
