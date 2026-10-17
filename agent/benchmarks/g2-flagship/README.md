# Disposable G2 flagship

Prepared only for the October 17 owner-authorized qualification. It uses the
`pc_g2_qa_20261017` schema in `gotyqamdmjxadntkvhkk`, a disposable login role with
no readable business tables, RLS, and a verified TLS pooler connection.

`npm ci --ignore-scripts` and `npm test` install and check the local app.
`npm start` requires a creator-injected `PC_G2_DATABASE_URL`; it fails clearly
when absent or on the wrong target and never opens an unexpected Keychain prompt.
No credentials belong in Git, logs, screenshots, command arguments or browser
code. The server exports only synthetic task data and a dummy-canary digest.

The current app has 28 API/browser-runtime/lifecycle/target-guard regressions, including malformed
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
These fixtures never read a hosted credential and are not proof of
the hosted app's Supabase connection.

`test/chrome-owned.mjs` is an opt-in browser process fixture confined to the
October 17 b1 QA directory. Start it through Personal Commands `process.start`;
terminate only that owned session to simulate a crash. Use `--restore` and the
visible Chrome Restore action as needed. Never use an unrelated user's Chrome
process or profile as a crash fixture. Neither the live fixtures nor Chrome
launcher run during the ordinary unit test command.

## Opt-in hosted acceptance

The October 17 hosted QA schema/role and obsolete Keychain item were removed
after acceptance. These scripts do not recreate cloud resources automatically.
Prepare the exact isolated schema and limited role only with owner authorization.

`node test/hosted-ephemeral.mjs --rotate-disposable-role-and-start --with-http-check`
checks the exact project, empty QA table, migration count, restricted role and
absence of outside-table privileges. It generates a fresh test-role password in
memory, rotates it through the already authenticated management CLI's anonymous
stdin pipe, and injects it into the app child's environment. It never reads a
Keychain credential or changes an ACL. TLS uses the bundled official public CA
and preserves hostname verification. Post-rotation `28P01` retries use the same
credential, three attempts maximum, 15 seconds apart; TLS and unrelated errors
are never retried as authentication-cache failures.

The opt-in HTTP test uses only synthetic QA rows. Independently verify its row
counts, then stop the app before exact schema/table/role cleanup. Do not run
destructive lifecycle tests against business tables or the live emergency stop.

The owner explicitly authorized the temporary protected Preview on October 17.
Exact target: `qc-preview`, project
`prj_PRNuWFLH0k8KE63m9D8HAAQ6JR02`, owner team `komlan-kouhikos-projects`,
Preview only, no main merge or production-domain assignment. The attempted
branch-scoped write-only Secret was rejected because this isolated QA branch
was absent from the project's connected repository. The actual acceptance used
single-deployment encrypted runtime variables. Values reached the CLI through
its child environment; only variable names appeared in arguments. This does
not prove runtime consumption of a project-level write-only Secret.

The dated `preview-create`, `preview-check`, `preview-finish` and
`preview-database-cleanup` fixtures require explicit flags and exact target,
source/journal and owned-resource checks. They are evidence/reproduction scripts
for this specific run, not a general installer or CI job. They never run during
`npm test`. Do not rerun their lifecycle against an existing or reused QA area.
The final Preview, Development canary, automation access token, schema and role
were removed and independently checked. See
[the Preview acceptance report](../../../docs/G2-PREVIEW-QA-2026-10-17.md).

Native `vercel curl` can create an automation protection-bypass token. Keep
deployment protection enabled, track any token created for QA, revoke only that
owned token after checks, and do not invoke that command again after revocation.
