# Local application recovery policy fix — 2026-11-05

Force-closing a local app previously became a destructive action with an unknown environment. Even an authenticated owner in Full mode received AUTHORIZATION_REQUIRED because the target registry only verified Git/cloud targets.

The shared target registry now verifies the exact local process before classifying app.recover as local. Windows checks the PID, executable name and process lifetime with a bounded OS query; macOS uses the existing main-app identity and protected-app checks. Native recovery independently rechecks app/PID before acting. Caller claims cannot supply locality. Unsupported platforms receive no invented application capability. Stop and Private Human prevent even the identity probe; all existing owner, Restricted, standing-policy and organization restrictions remain in force.

The device relay now retains only bounded policy decision, reason code and version so future refusals are diagnosable without returning raw arguments or private error details.

Local final-source focused acceptance: Windows 51/51 passed; Mac 50 passed and one Windows-only live identity probe skipped. The regression failed before the fix. These include actual Windows process probing, native managed-process concurrency, transport reason filtering, wrong targets and existing cloud/owner restrictions. Broader fresh-tree suites were also attempted; they have unrelated missing native/control build and sibling-source prerequisites, so they are not represented as all-green qualification.

Fleet delivery must preserve existing native helpers, owner state, privacy controls, pending receipts and independent sidecars. No user data or configuration backups are authorized for this task. Live disposable-process app.recover acceptance and exact installed-code verification are required before claiming deployment. Offline devices remain pending until observed online with the fix; browser-only Linux does not expose local app.recover.
