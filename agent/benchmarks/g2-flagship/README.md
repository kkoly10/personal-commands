# Disposable G2 flagship

Prepared only for the October 17 owner-authorized qualification. It uses the
`pc_g2_qa_20261017` schema in `gotyqamdmjxadntkvhkk`, a disposable login role with
no readable business tables, RLS, and a verified TLS pooler connection.

`npm ci --ignore-scripts`, `npm test`, and `npm start` run the local app. The
launcher reads its connection URL from the dedicated macOS Keychain item.
No credentials belong in Git, logs, screenshots, command arguments or browser
code. The server exports only synthetic task data and a dummy-canary digest.

The current app has 16 API/browser-runtime regressions, including malformed
payloads, strict UUID types, bounded platform-parsed bodies, concurrent/replayed
submissions and a pending request surviving page reload. Pending synthetic form
state is kept in tab-local sessionStorage; it never auto-submits on page load.
If storage is unavailable, in-memory retry still works; cross-reload persistence
in that restricted case is not promised.

## Opt-in local integration fixtures

`node test/local-live-server.mjs` requires the uniquely owned PostgreSQL UNIX
socket `/tmp/pc-g2-pg-20261017-a1`, no TCP listener, and an unused QA schema.
It serves only `127.0.0.1:61930`, marks API replies as local fixtures, and records
the exact served HTML digest. `node test/local-live-check.mjs` runs real HTTP/SQL
checks, including concurrent retries and failure after commit, and removes its
rows. Stop the server with SIGTERM to drop only its locally created QA schema.
These fixtures never read the hosted Keychain credential and are not proof of
the hosted app's Supabase connection.

`test/chrome-owned.mjs` is an opt-in browser process fixture confined to the
October 17 b1 QA directory. Start it through Personal Commands `process.start`;
terminate only that owned session to simulate a crash. Use `--restore` and the
visible Chrome Restore action as needed. Never use an unrelated user's Chrome
process or profile as a crash fixture. Neither the live fixtures nor Chrome
launcher run during the ordinary unit test command.

A preview needs separate owner authorization because an earlier instruction
prohibited Vercel deployments. Exact intended target: `qc-preview`, project
`prj_PRNuWFLH0k8KE63m9D8HAAQ6JR02`, owner team `komlan-kouhikos-projects`,
Preview only, no main merge or production-domain assignment. Its QA database
URL must be a sensitive, branch-scoped Preview variable. Delete deployment,
variables, QA schema and disposable role after acceptance; verify absence and
the unchanged migration count. Do not rerun setup against an existing QA area.
