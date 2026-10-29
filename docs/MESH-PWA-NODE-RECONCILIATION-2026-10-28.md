# Mesh portal handoff after a one-device node move

The existing production `PC_MESH_RECOVERY_NODE_OVERRIDE` changes the native
Mesh RPC node pin, but the PWA's separate `PC_REMOTE_CONTROL_CONFIG` mapping
previously kept its old portal node. A re-enrolled computer could therefore
have a corrected AI relay pin while the PWA opened an outdated Mesh desktop.

The web server now projects the validated one-device recovery override into
the PWA handoff only when the two configured origins and that device's old
node identity match exactly. It retains every other device mapping and the
existing embed setting. Different origins, missing or conflicting pins,
new-node collisions, and an invalid optional Mesh override leave the previous
human handoff untouched without breaking other workspace routes. The adjusted
node is checked by the existing portal and frame URL validators; no Mesh
credential or provider session is exposed to the PWA.

This corrects a server-side mapping. It does not establish that the Mesh
agent is online, that an owner has a provider login, or that an AI can control
the desktop. `mesh.recovery.call` remains the explicit AI route. If that
named tool is absent from a ChatGPT connection, the connection's tool list
must be refreshed. A host safety rejection remains a rejection; this change
does not create another invocation path.

The focused mapping tests include matching raw-hex and encoded node identities,
an exact second-device preservation check, old-frame rejection, and mismatched
origin, pin, enrollment and duplicate-node controls. Production deployment,
host tool-list refresh, exact provider preflight and target-screen effect
verification are separate acceptance steps.

Local Node 24 verification: the focused MCP, override and remote-control suites
passed 40/40. The full cloud suite passed 407, skipped 12, failed zero after
installing the declared cloud and agent dependencies in this isolated checkout.
The first full-suite attempt could not load four tests because the agent-side
`zod` dependency was not installed in the fresh worktree; that environment
prerequisite was restored before the successful run. The roadmap checker
reported `ok: true` with 163 registered MCP tools. No device installation or
production publication is implied by these source checks.
