# Personal Full-Stack Live Results — 2026-10-15

## Summary

First substantial live run of `PERSONAL-FULLSTACK-CAPABILITY-BENCHMARK.md`.

Current full-stack estimate: **8.7/10**. The agent is already useful for serious engineering work, but is not yet at the 95% Personal Assistant 1.0 target.

## Passed

### Coding/debugging
- Built a disposable frontend + Node API + persistent JSON store.
- Added validation and automated tests.
- Introduced a known health-response defect.
- Test run isolated the exact `"okay" !== "ok"` failure.
- Repaired the exact occurrence with a semantic file edit.
- Reran tests: 2/2 passed.
- Started the app and opened it in Chrome.
- Filled and submitted its UI semantically.
- Verified the Saved state and created item.

### Processes
- Long-running process start/read/stop passed.
- Environment override passed.
- Deliberate port conflict surfaced `EADDRINUSE`.
- Recovery on a second port passed.

### Real Korent repository
Read/verification only; no product code was changed.
- TypeScript `--noEmit`: exit 0.
- Unit tests: **5,082 passed, 0 failed**.
- Next.js production build: exit 0.
- Build completed TypeScript and 144 static pages.
- GitHub remote `ls-remote` and `fetch --dry-run` passed.

### Git
- Disposable repo init/status/add/commit/log passed.
- Branch creation/switch passed.
- Remote push remains intentionally blocked in Developer mode.

### Vercel
- CLI identity passed.
- Deployment listing passed.
- Dashboard opened in Chrome.
- Local benchmark folder linked to an existing Vercel project.
- Deployment inspect passed.
- Created a disposable **Development-only** environment variable.
- Verified it existed.
- Removed it.
- Verified removal.
- Confirmed no new deployment was triggered.
- Created and removed a second disposable Vercel `sensitive` variable; Vercel did not echo its value in the creation response.

## Partial / failed areas

### Supabase
Mac CLI can list projects, so it is authenticated, but the current credential is under-scoped for broader development work.
- Edge Functions read returned missing `edge_functions_read`.
- `supabase link` returned insufficient project privileges.
- Mac CLI and the ChatGPT Supabase connector currently expose different organization/project inventories.

Required direction: deliberately provision a least-privilege scoped Supabase PAT for the Mac CLI and reconcile which Supabase account/org the personal agent should use.

### Full developer profile
Current mode remains Developer.
- semantic Git push is blocked;
- visible Terminal.app execution is blocked;
- raw shell is not yet available through the intended persistent Full profile.

This is an expected product gap, not a process-engine defect.

### Vercel browser UI
The environment selector exposed an Accessibility popup labelled `Production`. Attempts to select Development returned action acknowledgements without a proven selected-value change.

Required fix: semantic select/popup actions must verify the post-action selected value and fail closed when state cannot be proven.

### Connection resilience
The earlier OpenAI tunnel/control-plane outage remains the top availability defect even though the connection later recovered automatically.

### Secret handling
Vercel project linking created a real `.env.local` containing an OIDC credential. We did not read or expose its contents and Vercel added it to `.gitignore`. The observed local file mode was 0644; secret-bearing generated files should be reviewed for stricter local permissions.

## Important policy finding

Developer mode's semantic tools restrict some remote-changing operations, while authenticated developer CLIs such as Vercel can perform their own remote operations through allowed process execution.

For the personal trusted-owner profile, broad developer authority is intentional. For a future commercial guarded mode, process/network isolation must align with the policy claims rather than relying only on semantic tool checks.

## Priority defects

1. P0 — tunnel/control-plane resilience, diagnostics and eventual fallback transport.
2. P1 — persistent Full / Trusted Owner personal profile.
3. P1 — Supabase CLI credential/account reconciliation.
4. P1 — password-manager sensitive-surface fix must be validated after its current CI failure.
5. P1/P2 — post-action verification for popup/select controls.
6. P2 — stricter handling of generated credential/env files.
7. P2 — distinguish ChatGPT client safety refusals from Personal Commands policy failures in diagnostics.

## Current conclusion

Personal Commands has demonstrated that it can code, debug, run large test suites, build a real Next.js application, manage long-running local processes, use Git/GitHub read workflows, administer Vercel through CLI and browser, and safely perform a disposable Vercel environment-variable write/verify/delete cycle.

Supabase administration, persistent Full-mode development, transport resilience, and some complex semantic UI controls remain the clearest weaknesses.
