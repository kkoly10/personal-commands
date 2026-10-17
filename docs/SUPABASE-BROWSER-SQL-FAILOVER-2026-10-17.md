# Supabase SQL Editor — Phone-First Browser Fallback Qualification
October 17, 2026 | Personal Commands Mac | Installed release `efd68e13068694e78b38efdfbc47c4d8d43f4596`

## Operational result

**READ-ONLY BROWSER SQL QUALIFIED (NOT PRODUCTION DDL/WRITES).**

The existing private Personal Commands ChatGPT MCP connection successfully controlled Chrome on the owner's Mac, reused the signed-in Supabase Dashboard, selected the exact `couranrllc / rental-software` project (ref `gotyqamdmjxadntkvhkk`), wrote SQL in Supabase Studio's browser editor, executed it, and read the actual result grid. That browser account/project ref independently matched the connected Supabase MCP project's account context. It **did not** match the Mac CLI's earlier project inventory; do not silently reauthenticate or cross-wire credentials.

The first SQL query succeeded: marker `pc_browser_qa_20261017`, answer `42`, database `postgres`. An immediate subsequent editor update failed with `CONTROL_MISSING`, even though an expanded Accessibility snapshot showed the editor at index **504**. The native helper used a default traversal limit of 500 for semantic actions. Commit `efd68e1` gives semantic `press`, `focus` and `set_text` a 1,200-element default, retains ordinary reads at 500 and keeps the 2,000 cap. Source tests **405/405**, staged preflight and rollback tests **14/14**, and a real installed-agent release all passed. Repeated SQL editing then succeeded through the same actual browser tab with the editor at index 505.

A catalog query returned `postgres, true, 1`, matching a separate read-only query through Supabase's direct MCP connector to the identical project ref. A deliberately invalid `SELECT` produced PostgreSQL `42601` near `from`; no stale success was accepted. A recovery query returned **9**. A separate keyboard path—semantic focus at depth >500, Cmd+A, `ui.type`, exact editor inspection, Run—executed a multiline CTE returning `10` and `3`.

The QA draft was closed and discarded in the SQL Editor. Chrome then required a second browser `Leave site?` confirmation before closing the temporary Supabase tab; this was handled only after verifying the active Supabase URL. The original two Chrome tabs and their authenticated session were restored. **No business rows, schemas, tables, production variables, or credentials were modified.**

## Decision path when a CLI fails

1. **Direct Supabase MCP**, when its connected project ref matches the intended database: execute SQL through `execute_sql` and independently verify a result. This usually avoids brittle browser UI and local CLI auth, but project and token scopes can differ.
2. **Personal Commands Mac CLI**, when authenticated for the exact project and the operation is appropriate for versioned migrations, code generation or local development. Before every remote action verify target project ref, account and privileges.
3. **Personal Commands Mac browser fallback**, when the local CLI is unavailable or lacks access but the user's signed-in Supabase Dashboard has appropriate permissions. It is a genuine independent interaction path over the same existing Personal Commands MCP integration; it is **not** a second direct database connector.

### Verified browser fallback sequence

- Use `browser.list_tabs` and `browser.open_url` to select the authenticated Supabase Dashboard without disturbing existing tabs.
- From the dashboard, navigate to the correct organization and project. Read `browser.front_url` and match the full project ref before doing anything. Verify Chrome's window includes `SQL Editor | <project-name>`. Do **not** infer scope from a label alone.
- Check no CAPTCHA/MFA challenge or unrelated modal is blocking interaction; leave provider-owned challenges to the user.
- Inspect with `ui.snapshot({expectedApp:"Google Chrome",maxElements:850})` (raise within the built-in cap only as needed). Look for one enabled `AXTextArea` named `Editor content` and one `AXButton` named `Run`.
- Call `ui.set_text` with `role:"AXTextArea"`, `name:"Editor content"`, the exact SQL and an expected window/project label. Independently read `ui.snapshot(includeValues:true)` and require the editor's nonsecret value to equal the intended SQL. Never rely on an `acted:true` alone.
- For an alternative keyboard path, focus the exact `AXTextArea`, verify it is focused, use Cmd+A and `ui.type` for short statements, then verify the exact SQL again before Run.
- Call `ui.click_element({role:"AXButton",name:"Run"})` with expected Chrome/window. Inspect the results grid for the expected row/value. If a SQL error appears, record its actual code/message and do not count execution as success. The SQL Editor sometimes adds a default row `LIMIT`; check settings for statements sensitive to this.
- For changes to a **dedicated non-production** database, also verify the intended state through a separate query or authorized Supabase MCP read. Never assume all users' browser, Mac CLI and connected Supabase MCP accounts share permissions.
- If the QA query is unsaved, close exactly its SQL Editor tab, verify and choose `Discard changes`. Close only the browser QA tab, handle any `Leave site?` confirmation once after checking URL, and confirm original tabs are restored.

## Adversarial guarantees and remaining gaps

- Tested both positive and negative SQL outcomes, recovery from a syntax error, project-accurate UI targeting, wrong-window refusal and no blind duplicate execution.
- Native Accessibility action depth was expanded without disabling title/role or foreground checks, or altering Full Control/private tunnel selection.
- A separate UI action for every step means a concurrent human could still change tabs between checks. The current expected-window guard and URL rechecks lower the risk but do not create an atomic multi-action browser transaction.
- **Writes, migrations and DDL were deliberately not executed against this production project.** A dedicated disposable dev database is needed for browser-side create/update/drop qualification. Never launch a paid Supabase branch or provision a project merely for QA without cost assessment.
- A changed Supabase Dashboard or a deep tree beyond 1,200 semantic nodes could require further reliability work; positive acceptance reflects this installed UI version, not permanent immunity to provider changes.
- A browser UI fallback is slower and generally more brittle than direct API/MCP calls. Prefer direct Supabase MCP for most SQL, and browser as the independently tested secondary path.

Evidence: [preinstall defect and source test](evidence/2026-10-17/supabase-browser-ui-sql-preinstall.json), [real installed SQL and cleanup tests](evidence/2026-10-17/supabase-browser-sql-postinstall-verified.json).

## Architecture note: what MCP is

`ChatGPT iPhone` acts as the model/tool host. The existing private Personal Commands integration advertises an MCP tool registry and forwards authenticated calls through the pre-existing private tunnel to the **locally loopback-bound** `agent/apps/mcp-http` server on the Mac. The server enforces its local bearer credential and hands calls to the agent runtime; the runtime then chooses the macOS Accessibility helper, Terminal, process manager, filesystem or browser automation. Tool responses return through the same channel.

The protocol defines tool discovery, structured tool arguments and returned results; it does **not** itself implement Chrome clicks or SQL execution. The Supabase MCP connector is a separate MCP server/connection with its own provider authorization, distinct from Personal Commands' browser and CLI automation. A healthy MCP connection proves transport, not that every advertised operation works. Continue checking side effects and independent postconditions.

## Production write/DDL extension — October 17

With explicit user authorization, the same installed Personal Commands MCP browser route executed production SQL **only inside a uniquely named private QA schema**, then removed all QA objects. These were genuine PostgreSQL writes and schema changes, not simulated migrations.

On project `rental-software` (`gotyqamdmjxadntkvhkk`), the browser created `pc_agent_prodqa_20261017_r6c4` and `probe` in a transaction; confirmed RLS and denial of `anon`/`authenticated` usage and SELECT; altered the test table by adding a column; inserted and updated one QA row; observed expected duplicate-PK SQLSTATE `23505`; confirmed a rolled-back INSERT remained absent; and deleted the QA row. The final browser transaction dropped the **exact table then the exact schema** without CASCADE. Separate Supabase MCP queries verified every important postcondition.

Cleanup verification showed **zero matching schemas, zero QA tables, zero rows, and unchanged Supabase migration history of 541 entries** with the same latest migration. The unsaved SQL Editor test draft was discarded and the third Chrome test tab closed; original authenticated tabs were preserved.

Additional UX reliability observations: Monaco auto-indented a multi-statement script, and its AXTextArea exposed only the viewport. Before executing the transaction, the full SQL was selected and copied to verify all 13 lines, then the original clipboard was restored. Selection changed the toolbar action from `Run` to `Run selected`; exact button names must be used. Concurrent Safari/Chrome foreground changes were caught as mismatches and reconciled through the exact Chrome tab. DELETE and DROP correctly presented Supabase's destructive-operation confirmation; each was explicitly scoped, confirmed once, and independently verified.

**Qualification boundary:** A reversible, browser-executed migration-style DDL transaction is now proven in production. A **versioned `apply_migration` workflow was not used** because the user required all QA effects removed and versioned migration history would persist. Follow the same source-controlled migration review/rollback procedures for real releases rather than using this disposable test as a migration-history benchmark.

Evidence: [Production browser SQL writes and complete cleanup](evidence/2026-10-17/supabase-browser-production-write-cleanup.json).
