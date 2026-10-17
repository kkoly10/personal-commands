# Disposable G2 flagship

Prepared only for the October 17 owner-authorized qualification. It uses the
`pc_g2_qa_20261017` schema in `gotyqamdmjxadntkvhkk`, a disposable login role with
no readable business tables, RLS, and a verified TLS pooler connection.

`npm ci --ignore-scripts`, `npm test`, and `npm start` run the local app. The
launcher reads its connection URL from the dedicated macOS Keychain item.
No credentials belong in Git, logs, screenshots, command arguments or browser
code. The server exports only synthetic task data and a dummy-canary digest.

A preview needs separate owner authorization because an earlier instruction
prohibited Vercel deployments. Exact intended target: `qc-preview`, project
`prj_PRNuWFLH0k8KE63m9D8HAAQ6JR02`, owner team `komlan-kouhikos-projects`,
Preview only, no main merge or production-domain assignment. Its QA database
URL must be a sensitive, branch-scoped Preview variable. Delete deployment,
variables, QA schema and disposable role after acceptance; verify absence and
the unchanged migration count. Do not rerun setup against an existing QA area.
