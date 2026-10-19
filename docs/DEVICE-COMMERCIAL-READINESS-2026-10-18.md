# Device connection and Windows execution: implementation contract

The owner expanded the work on October 18: make adding devices and connection
recovery commercially dependable, then enable a specialized agent to operate
Windows with the practical breadth of the Mac setup. Do not add approval gates,
roles, mandatory timeouts for owner access or new security-product features.
Existing transport credentials, local privacy and stop behavior are preserved.

Commercial quality is an acceptance target, not a label earned by unit counts.
No physical reboot, public multi-tenant readiness or complete Windows parity is
claimed until the corresponding live acceptance is recorded.

## Serial adversarial design pass

| Weak design | Consequence | Implementation/acceptance |
| --- | --- | --- |
| A Mac-hosted LAN hub is the only connection | Windows disappears when the Mac sleeps or changes network | Independent Vercel connection service; isolated Supabase persistence; both executors connect outbound |
| Presence and in-flight work live in one server's memory | Deployments lose identities or replay effects | Persistent identities and receipts; atomic one-time queue claim; dispatched work never returns to queued |
| A global selected computer | One chat changes another chat's target | Explicit device ID on every device operation; original Mac tool contracts retain a fixed Mac target |
| A background parent exits but its child survives | Duplicate agents, failed reconnects, unexplained busy state | Native Windows kill-on-close job; owned-descendant test; supervisor restarts failed workers directly |
| Installer writes into MSIX-virtualized AppData | Logon task cannot see files | Install under the real user home; validate from Task Scheduler's actual context |
| mDNS picks an unusable IPv6 route | Intermittent timeouts despite a healthy service | Explicit IPv4 for private `.local` hubs; public cloud uses normal verified TLS routing |
| Multiple tunnel replicas target separate host runtimes | Initialization and calls reach different computers | Replicas may target only the same stateless/shared-state cloud MCP service; never separate stdio/local runtimes |
| UI tools report successful input without checking effects | Agent continues after a wrong-window or no-op action | Native Windows providers with real app/window discovery and owned-fixture effect checks |
| Windows advertises Mac-only operations | Agent gets misleading capability lists | Platform-specific providers and current capability announcements; no false FaceTime/Keychain parity |

The OpenAI tunnel client's official enterprise guidance permits redundant HTTP
replicas only when they address equivalent stateless/shared-state backends:
https://github.com/openai/tunnel-client/blob/master/docs/enterprise-customer-onboarding.md
This lets the existing connection keep its authentication model without adding
OAuth, execution approvals or an approval UI. The existing Mac tunnel must not
be duplicated while it still targets a host-specific backend.

## Hosting and isolation

The owner selected Vercel team `komlan-kouhikos-projects` and explicitly chose
the existing rental Supabase project `gotyqamdmjxadntkvhkk`. Personal Commands
uses the dedicated `pc_connection` schema and the prefixed
`public.pc_connection_dispatch` entry point. Rental tables, triggers, policies,
accounts and workflows are not reused or modified. The connection API gets a
credential confined to this entry point, not the rental service-role key.

Initial database acceptance exercises separate service instances against the
actual isolated schema: one-use invitations, concurrent claim, uncertain
reconnect, wrong credentials, revocation and deadline expiry.

## Acceptance sequence

1. Existing Mac behavior, Full selection and rollback remain healthy.
2. Device enrollment, explicit routing, offline status, deploy/reconnect and
   crash recovery work through the cloud service on both physical computers.
3. Two always-on cloud connector replicas reach the same shared-state cloud
   MCP backend. Both computer-hosted ingress processes are retired; sleeping
   computers do not remove cloud discovery. No duplicate host execution occurs.
4. A normal add-device flow installs into the actual user context, persists
   across sign-in, reports useful diagnostics and supports update/rollback.
5. Windows native app/window discovery, focus, semantic reads/actions,
   keyboard/mouse/scroll, clipboard, browser operations, terminal/process work,
   files/Git/downloads and application lifecycle are independently verified.
6. Run failure-oriented passes: stale windows, duplicate names, target loss,
   desktop lock, lost responses, worker death, server restart and partial
   upgrades. Correct uncertainty is recorded rather than converted to success.

Stage 1 precedes the broad Windows rollout. Source-only and mock-only portions
remain marked as such. Any external hosting or client configuration constraint
must be stated precisely; it is not replaced by another product approval flow.
