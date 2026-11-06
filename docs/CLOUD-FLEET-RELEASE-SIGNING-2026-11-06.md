# Owner development cloud release signing

This design uses the existing Vercel `PC_RELEASE_SIGNING_KEY` without returning,
copying, or rotating the private key. The owner authenticated `POST
/admin/releases/prepare-sign` endpoint accepts only the existing single
account's `owner-development` channel. Its owner Bearer token is release
signing authority for this personal development lane. It is not a commercial
multi-tenant signing policy.

Before signing, the endpoint independently downloads each hosted archive,
checks bounded archive bytes, the exact tree inventory, platform metadata and
executable profile, and compares every Mac native row with the current signed
Mac archive. The only allowed native addition is the three exact reviewed PTY
source, build-record and arm64 binary hashes pinned in server code. Each
Windows request also requires a fresh readback from the enrolled target: the
server invokes the pinned `C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`,
hashes the administrator-owned reader in the same process, and verifies the
committed protected manifest, rollback availability and all 11 installed
target hashes. Caller-provided installed baselines never waive that readback.

The database receipt binds one request ID and fingerprint to one signed
envelope and channel sequence under the existing account row lock. A release
insert with a different digest cannot consume its still-valid reserved
sequence. A new candidate expires within one hour and the previous signed
head must outlive that candidate by at least one hour. If the head is too
close to expiry, use the existing owner status route to renew it, then create
a new plan at the new next sequence. An abandoned candidate's reservation
therefore expires while the old head is still valid; the next status or offer
can renew the old release. Publish a prepared candidate promptly. A lost HTTP
response is reconciled by the exact receipt; the local
preparation command persists its request ID before dispatch and verifies the
returned signature against the pinned public key. Automatic renewal defers
only while a conflicting signed intent is valid. The rollback SQL refuses to
remove the receipt schema after any receipt exists.

The `sourceCommit` and local qualification record are owner assertions.
Archive integrity and native continuity do not prove that hosted JavaScript
was built from a particular Git commit. The receipt reports
`qualificationIsAttestation:false`. A future commercial signer needs an
independent build attestation or reproducible build proof. The owner token is
already a privileged device-command credential and must remain private.

## Delivery gates

1. Finish integrated review and freeze the producer source. Build new Mac,
   Windows and Linux archives from the same commit; the retained Mac native
   binaries and reviewed PTY addition must match the server's exact pins.
2. Verify the live owner authenticated release status and the **current**
   signed Mac head's hosted URL, bytes and digest. A historical URL's HTTP 200
   response is insufficient.
3. Confirm the Vercel project actually permits the configured 300 second
   function duration. The candidate and prior Mac archive checks run
   concurrently; the live Windows readback follows them.
4. Apply the exact new Supabase migration as one reviewed transaction to the
   shared database, read back table, trigger and function definitions, then
   record only that migration version. Do not run `db push` or change unrelated
   Rental migration history. Follow
   `docs/TARGETED-FLEET-RELEASE-DEPLOYMENT-2026-11-04.md` for the existing
   database route and production preflight.
5. Deploy the reviewed endpoint, prove an imported route reaches the fixed
   hosted verifier, prepare the one immutable release, publish its returned
   envelope, then verify actual installed versions and device functions.

Until those gates are met, the endpoint and migration are source work only;
no production signing, publication or installation is claimed.
