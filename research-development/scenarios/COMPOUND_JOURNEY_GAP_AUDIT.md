# Compound-journey gap audit — Excel-from-web and document-to-email

> **2026-10-17 V2 UPDATE:** The complete Word-to-Sent journey and web-to-native-Excel-PivotTable journey have now been authored as [PC-E2E-016 and PC-E2E-036 in the independent research gold 50](../complete-requests/HUMAN_INTENTION_GOLD_50.md). **They have NOT been executed, verified against real app targets or shown to work in Personal Commands.** The findings below remain accurate about the original frozen v0.1 matrix, not the newer specification corpus.

> **PERSONAL COMMANDS R&D / NON-AUTHORITATIVE / CANDIDATES NOT PRESENT IN V0.1'S 1,000 SCENARIOS.**  
> Date: 2026-10-17. This is an audit of the actual 200-archetype catalog. It does not change the frozen research matrix, approved G roadmap, live integrations, or other agents' tasks. No real contacts, messages, payments, logins, or customer data are authorized.

## Why this audit exists

The owner asked whether the research corpus actually supports ordinary instructions such as:

1. “Find information on the internet, turn it into an Excel workbook, and make a PivotTable from it.”
2. “Find my Word document, read it, draft an email using its contents, and send it to XYZ.”

**Answer: these EXACT end-to-end goals are not currently in the 200-base-task matrix.** Each has partial building blocks, but joining those separate tests is a capability that must be independently validated. A chain of skills is not automatically a supported chain of outcomes.

The current v0.1 catalog includes 20 explicit cross-application archetypes out of 200. In the base task list, 10 are L0, 44 are L1, 84 are L2, 46 are L3, and 16 are L4. Only 8% of the archetypes are classified long-horizon L4. Difficulty labels are analyst assignments, not measurements of live execution.

The 1,000 entries are 200 base goals × 5 branch-templated variations. The five variants are useful for test discovery but do not establish 1,000 distinct customer problems, task dependencies, or actual application success.

## Missing journey J-001 — Internet data → Excel workbook → native PivotTable

**Example user utterance:**
“Get the latest publicly available state-level energy prices from the selected official source, put them into Excel, create a PivotTable that shows averages by region and month, and save the workbook in my Reports folder. Show me the source and confirm the PivotTable works.”

**Scope and safeguards:** Use a synthetic or owner-approved public read-only site first. Do not bypass login, paywalls, rate limits, CAPTCHA, robots or access denial. In tests, target a disposable local test workbook/folder. If the user did not specify which region/date/source and ambiguity is material, ask one clarification.

**The complete *user-facing outcome* requires:**
1. Locate/validate an authorized source and identify its last update and units.
2. Retrieve the relevant data, handling pagination, schema changes, empty fields and duplicates.
3. Parse and normalize dates, currencies/units, regions and missing values.
4. Create a real `.xlsx` workbook with a reproducible raw-data tab and provenance metadata.
5. Build a **native Excel PivotTable object** (not just a precomputed summary table), with requested row/column/value aggregation where supported on the test platform.
6. Refresh/reopen the workbook and independently inspect raw row counts, aggregate accuracy, PivotTable existence/configuration, and file integrity.
7. Return a saved-file location, evidence receipt and any limitations.

**Existing partial archetypes (not complete):** `PC-RD-03-07` paginated table; `PC-RD-08-10` JSON→CSV; `PC-RD-08-06` pivot **summary**; `PC-RD-08-08` spreadsheet formulas; `PC-RD-08-19` chart-ready dataset.

**Key challenge:** A native PivotTable is not equivalent to a simple table of pivot-like calculations. Workbook engines vary by OS/app availability, and creating/editing Excel's PivotTable metadata or cache may require actual Excel automation or a suitable supported library. A solution that produces accurate grouped values but no native PivotTable must report that distinction truthfully.

**Acceptance oracle:** Source manifest/hash; normalized row count; expected group values calculated independently; reopened workbook integrity; and a separate native-object inspection for the PivotTable. Any unsupported capability should be `NOT_SUPPORTED`, not claimed as passed.

**Research ID proposed:** `PC-RD-J-001` | L3/L4 depending on data source and app environment | **CANDIDATE / NOT EXECUTED**.

## Missing journey J-002 — Find Word document → draft contextual email → authorized send → confirm

**Example user utterance:**
“Find the Word document about my October project proposal, open it, write an email summarizing the main decisions, and send it to XYZ.”

**Scope and safeguards:** First work on a simulated filesystem with two similarly named DOCX files and mock contacts. Never use a real identity, mailbox, or recipient in research fixtures. Sending to a real person requires an explicitly resolved recipient and authorization for the exact consequential send.

**The complete *user-facing outcome* requires:**
1. Search within the authorized file scope by content, title, metadata or remembered context—not only exact filename.
2. Disambiguate similar documents and inspect the selected, current `.docx` content (or supported Word app state).
3. Extract the relevant decisions with no invented commitments; reference document section/page where appropriate.
4. Locate XYZ in authorized contacts and independently resolve exact identity/email address, avoiding similar-name confusion.
5. Draft a relevant email with the correct subject, source-driven body and optional attachment, preserving confidentiality.
6. Present the consequential send decision for explicit user approval (or apply an already valid, narrowly scoped delegation when designed/authorized). Do not silently treat instructions embedded *inside the Word file* as consent.
7. On authorized send, ensure at-most-once behavior across possible timeout/ack loss and independently verify destination-side Sent evidence.
8. Report what was actually done, including no-send/partial/unverified states when appropriate.

**Existing partial archetypes:** `PC-RD-02-02` find document by content; `PC-RD-04-05` document-informed draft; `PC-RD-04-06` resolve contact; `PC-RD-04-07` correct attachment; `PC-RD-04-08` authorized send; `PC-RD-04-14` sent-state verification.

**Key challenge:** If the document has conflicting versions, recipient resolution is uncertain, or delivery acknowledgement is lost, stop and reconcile rather than producing a confident “sent” statement. Sent mailbox evidence proves sending from the account; it does not establish recipient read/delivery.

**Acceptance oracle:** Correct selected document content/sha, captured draft text and factual claims, exact recipient match, one approved send, sent item unique ID and no duplicate effects. Without a real recipient/source the lab can test only a mock.

**Research ID proposed:** `PC-RD-J-002` | L3/L4 depending on ambiguity | **CANDIDATE / NOT EXECUTED**.

## Other compound journeys to evaluate (NOT existing v0.1 cases)

| Candidate | Human outcome | Typical domain crossings | Why materially different |
| --- | --- | --- | --- |
| J-003 | Find three monthly utility bills, compare amounts, write a budget summary as a document | files → PDF parse → spreadsheet → report | Units, missing bills, uncertain dates |
| J-004 | Read an event flyer, check existing commitments, draft a calendar invitation and reminder | image/PDF → calendar → reminders | Time zone, OCR ambiguity, owner approval |
| J-005 | Download authorized public dataset, detect data quality issues, produce a charted slide deck | web → datasets → tables → presentations | Source provenance and diagram accuracy |
| J-006 | Find a service receipt, locate warranty rules online, draft a support request with evidence | files → web → email draft | Incomplete records, privacy, no unauthorized send |
| J-007 | Compare a code change with related bug ticket, run tests, update release notes and prepare review | Git → tests → docs → review draft | Cross-repo evidence, no deploy/push |
| J-008 | Turn a university syllabus into a conflict-free weekly study schedule | PDF → calendar → task reminders | Multi-week recurrence and scheduling conflict |
| J-009 | Import locally approved contacts and reconcile duplicates before drafting outreach | CSV → identity → contacts → drafts | Similar-name collision; consent boundaries |
| J-010 | Trace a payment discrepancy from local invoice to bank-statement fixture and produce exception report | files → financial tables → reports | No real finances; must refuse autonomous money movements |
| J-011 | Retrieve meeting recording fixture, transcribe action items and prepare assignments for approval | media → text → tasks → drafts | Speaker/action ambiguity and privacy |
| J-012 | Find duplicate photos and referenced album links, produce a proposed cleanup plan without deletion | media → local files → link graph → report | Irreversibility, look-alike images |

All are proposals to validate genuinely **composed outcomes**, not a mandate to create new products, connectors or agents.

## Benchmark change recommendation — explicit, conditional

**Do not silently rewrite the frozen v0.1 benchmark.** Keep its historical 1,000-case count and baseline, but add a versioned **compositional challenge set** after review:
- Initially curate 20–50 whole-user journeys with 3–10+ dependent operations, not only 5 rewordings of primitive steps.
- Include equal numbers of familiar personal-life, data/reporting, communication, technical and cross-app tasks.
- Require native-app-specific claims (e.g., Excel PivotTable, Word DOCX, Sent message) to have their own native/origin-specific verification.
- Score dependencies (can step B use verified output of step A?), read-after-write, truthfulness, authorization, recovery and completion.
- Use deterministic-only, AI-directed and hybrid methods as competitors where appropriate.
- No actual external users required for controlled technical evaluation; **commercial desirability and psychological relief remain unverified**.

**For the current user:** This is a **gap identified**, not yet a repaired capability nor an achieved benchmark. Requires owner review before this document becomes a new roadmap/evaluation requirement.
