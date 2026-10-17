# Personal Commands — Cloud CLI and Remaining Operational Qualification
**Date:** 2026-10-17

**Installed source:** `c0cba424fbfcc21560f3842c52c1c0b71ff7a165`

**Mode:** Existing Full Control; owner trust active, kill switch inactive
**Evidence:** [cloud-and-remaining-operational-qa.json](evidence/2026-10-17/cloud-and-remaining-operational-qa.json)

## Executive result

The existing connected Personal Commands agent performed real Vercel Development environment create/read/update/delete with independent runtime verification; generated actual local Supabase CLI files and executed separate SQL create/insert/update/delete/drop operations against an isolated native PostgreSQL server; and qualified several previously unproven Mac commands using disposable resources. No SaaS production release was deployed or merged.

**Account authorization is still the blocking issue for Supabase hosted CLI.** Project inventory is different between the Mac CLI and the connected Supabase app: four project refs each, zero overlap. The CLI authenticates for listing but returns 403 missing `database_read`, `database_write` and `edge_functions_read` for required tasks. The connected Supabase app can independently run read-only SQL and list metadata. Do not silently copy provider tokens or assume these accounts/projects are interchangeable.

## Functional results and independent postconditions

| Task family | Real test | Outcome |
|---|---|---|
| Vercel CLI discovery and target selection | Compared 31 projects between CLI and connector, inspected exact `qc-preview` ID | **PASS** |
| Vercel CLI Development environment | On `qc-preview`, created a unique non-sensitive canary; confirmed it was absent from Production/Preview | **PASS** |
| Vercel CLI runtime verification | `vercel env run` handed the exact canary to a local Node process | **PASS** |
| Vercel CLI update | Updated the unique canary; fresh process saw new value, not stale value | **PASS** |
| Vercel CLI cleanup | Deleted unique canary; verified remote listing and runtime absence; trashed isolated link folder and `.env.local` without reading existing values | **PASS** |
| Vercel connected app environment listing | Same project refused with 403 Forbidden; Mac CLI fallback works | **CONNECTOR PERMISSION BLOCKER** |
| Supabase CLI project inventory | Read four projects, none matching the connected app inventory | **ACCOUNT SCOPE MISMATCH** |
| Supabase CLI hosted SQL query | 403 missing `database_write` for the CLI's Management API execution path | **BLOCKED** |
| Supabase CLI hosted type generation | 403 missing `database_read` | **BLOCKED** |
| Supabase CLI hosted function listing | 403 missing `edge_functions_read` | **BLOCKED** |
| Supabase connected app reads | `SELECT` constant succeeded; read schema, migrations, edge functions and branch metadata | **PASS THROUGH OTHER CONNECTOR** |
| Supabase CLI local artifacts | Generated real `supabase/config.toml`, timestamped migration and local Edge Function files | **PASS** |
| Supabase CLI on native PostgreSQL | Separate SELECT, CREATE, INSERT, UPDATE, DELETE, DROP; readback via independent `psql` | **PASS** |
| Supabase SQL failure propagation | Missing relation returned nonzero, not false success | **PASS** |
| Docker/Colima Supabase local stack | CLI available, daemon unavailable; intentionally not started on resource-constrained Mac | **NOT QUALIFIED** |
| `download.cancel` | Cancelled actual HTTPS transfer; final status `cancelled`, no file left | **PASS** |
| `system.eject_volume` | Mounted only a disposable test disk, ejected exact volume, confirmed disappearance | **PASS** |
| `facetime.status` / `facetime.prepare_call` | Prepared own recipient but did not place a call; cancelled and confirmed unprepared | **PASS (preparation only)** |
| `credential.fill_keychain` | Dummy Keychain credential filled a secure Chrome field; localhost server independently confirmed exact dummy | **PASS (one target)** |
| Credential-origin adversarial test | Wrong browser origin returned `ORIGIN_MISMATCH`, no extra submission | **PASS** |

### Operational trap discovered

An apparently read-only `supabase db query --linked --project-ref` call, issued from the agent repository's working directory, generated `supabase/.temp/linked-project.json`. That was detected through Git status, identified by creation time, and cleaned up without disturbing any existing user file. **Run cloud CLI operations from isolated workspaces** rather than an unrelated repository, even for reads.

Vercel `link` also downloads local environment configuration containing credentials. Run it only in an isolated directory; never print the contents. The exact QA directory was moved to Trash after cloud-side absence was verified.

### Credential verification caveat

The native Keychain helper returned `filled:true, valueVerified:false`, because the secure field did not expose plaintext through Accessibility. An independent local form submission proved that the correct dummy value was actually entered. Preserve the conservative `valueVerified:false` claim for other sites until their postcondition is independently observed. No human authentication dialog was bypassed and no real saved credential was read.

## Coverage numbers

**109 advertised operational tools** remain exposed by the existing private Mac plugin. Before this test round, a reconciled set of evidence contained **93 distinct operational tools with at least one positive live result**. These five previously open tools gained positive real task evidence: `download.cancel`, `system.eject_volume`, `facetime.status`, `facetime.prepare_call`, and `credential.fill_keychain`. The conservative union is therefore **98/109 with some positive evidence**; that is **not** 98 tools at 10/10 reliability.

The evidence file records **34 distinct QA cases**, including expected denials, negative tests, cleanup and several grouped real workflows. Do **not** treat all 34 as successful real-world tasks when calculating the global requirement of at least 100 distinct tasks and at least 95% success. Continue tracking functional postconditions, uncertain transport results, cross-account mismatches, and actual installed release tests separately.

## Required next gates

1. Reconcile which Supabase account/project inventory is intended for Mac automation. With legitimate provider authorization, grant only the CLI scopes needed by the user; independently verify the exact project ref and a read-only query, then use a **dedicated non-production database target** for any hosted writes. Never repurpose active rental or delivery business databases as a disposable QA target.
2. Resolve Vercel connected-app 403 if its native API calls are important; until then use the tested Mac CLI with explicit `--project` and `--scope`, never a guessed default project.
3. Test the actual Supabase local stack with Colima/Docker only when enough host RAM is available and without disrupting existing development sessions. The standalone PostgreSQL test is not equivalent to testing Supabase Auth, Storage, Realtime, and Edge Functions.
4. Keep active FaceTime calls, app upgrades and currently disabled features unqualified until a safe real-world target and operating requirements are satisfied.
5. Continue the 100-task benchmark and verify restart/reconnect, error recovery, no wrong-target actions, and idempotent retries with real independent postconditions.

**Preservation:** Existing private tunnel, Full Control, other repositories, production environments and source files were not modified by the cloud test commands. An unrelated pre-existing untracked file `docs/evidence/2026-10-17/mail-release-and-flagship-postinstall.json` was deliberately left untouched. Test-created Keychain item, Node server, browser tab, PostgreSQL server, disk image, Vercel canary and temporary directories were cleaned up; local transient files were moved to Trash.
