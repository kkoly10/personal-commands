# Targeted fleet release deployment

The `targeted-v1-` audience guard is a prerequisite for a one-computer Windows release. Do not sign or publish that release until the cloud code and the database guard are both live and verified. A one-device `deviceIds` list on an older release ID still permits compatible-fleet assignment.

## Verified baseline and migration route

The live Personal Commands release database is Supabase project `gotyqamdmjxadntkvhkk`: its sequence-5 device offer digests matched the connected Windows and Linux agents. On 2026-11-04, its `pc_releases.dispatch(text,text,jsonb)` definition MD5 was `26bd809f6b867646feb1ac1b19e11856`, equal to a disposable PostgreSQL 17 installation of this repository's October 30 release migrations. Its `releases` and `offers` columns match the new trigger references; neither table had a noninternal trigger; no `targeted-v1-` release existed.

This is a shared rental database with hundreds of migration-history entries absent from this repository. `supabase db push --dry-run --skip-vault --project-ref gotyqamdmjxadntkvhkk` fails with `LegacyDbPushMissingLocalError`. Do not run `db push`, mark unrelated rental migrations reverted, or replay the older Personal Commands migrations. The new migration must be applied once as a single explicit transaction with `supabase db query --linked --project-ref gotyqamdmjxadntkvhkk --file`, then verified. Supabase's documented `migration repair --status applied` records only this new version after the SQL is proven present; it does not execute SQL. Older manually applied Personal Commands migration-history gaps remain a separate reconciliation task.

## Application gate

1. Merge the cloud code and verify the production deployment actually serves the new `targeted-v1-` behavior. Keep the planned sequence-6 release unsigned and unpublished.
2. Recheck the live project ref, release dispatch MD5 above, absence of the two new trigger functions/triggers, and absence of `targeted-v1-` rows. The migration itself repeats the dispatch and absence checks and aborts on drift.
3. From `cloud/connection`, create a private temporary SQL file containing `begin;`, the exact tracked `supabase/migrations/20261104084420_targeted_release_audience.sql` bytes, and `commit;`. Review that file before execution. Run it with `supabase db query --linked --project-ref gotyqamdmjxadntkvhkk --file <temporary-file>`. The CLI was verified to accept an explicit `begin; ... commit;` request on this project. Do not retry an ambiguous response until readback determines whether both triggers were installed.
4. Read back the two trigger names, function definitions and MD5 hashes, and unchanged release dispatch MD5. A disposable PostgreSQL 17 run of the tracked migration produced `a60c2426531baa046554cb2e73523348` for `enforce_targeted_release_audience()` and `08726729c5202e8d7cb49db64c5f6cb4` for `enforce_targeted_offer_audience()`.
5. Only after matching SQL readback, run the supported CLI history repair for **only** version `20261104084420` with `--status applied --linked --project-ref gotyqamdmjxadntkvhkk`. Read it back in migration history. If the history write is ambiguous, query the exact version before retrying. Do not change the older rental or Personal Commands history entries.
6. Verify a targeted staging publication or a controlled offer test that proves an unlisted device gets no offer and the listed device gets the expected exact singleton offer. Then sign/publish sequence 6 using a `targeted-v1-` release ID and only the approved Windows device ID. Check the owner status and installed runtime afterward.

## Rollback

Before any targeted release is published, the reviewed `cloud/connection/supabase/rollback-targeted-release-audience-20261104.sql` removes exactly the two triggers and functions in a transaction. It checks that no targeted release exists and that the function definitions match this migration; a failed check leaves the guard installed. After SQL readback confirms removal, mark only version `20261104084420` reverted in migration history if it was recorded. The cloud deployment can then be rolled back.

After a targeted release is current, **retain the database guard**. Removing it while older cloud code can derive offers would permit unintended devices to receive the targeted release. Recover with a reviewed replacement cloud deployment or a later signed release and verify audience behavior before considering trigger removal.
