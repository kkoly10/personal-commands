# Personal Commands connection service and web workspace

The service retains the existing MCP/device routes and serves the public product page plus the direct-action workspace at `/app/`. The workspace uses the selected computer's current native catalog and the existing owner connection. It does not require an AI chat or provider key.

## Development

From the repository root:

```powershell
npm ci --ignore-scripts --prefix cloud/connection
npm run build --prefix cloud/connection
npm test --prefix cloud/connection
node cloud/connection/scripts/web-dev.mjs --live
```

The explicit live developer server listens on `http://127.0.0.1:4319/app/` and reaches the existing hub. On this enrolled Windows computer, `--live` reads the existing DPAPI owner vault in memory. Other development environments must supply the existing `PC_OWNER_TOKEN` privately. `PC_PUBLIC_URL` can select a clean HTTPS hub origin; its default is the current connection service. Never put keys in command arguments, URLs, screenshots, source or logs.

After app asset changes, regenerate the service-worker cohort with `npm run build --prefix cloud/connection`. Tests check that the cohort matches the assets. Only generic shell assets are cached. Device/API data and commands are not cached or queued offline.

## Preview configuration

The accepted preview uses the existing Vercel project and two Secret environment variables, scoped to Preview and `feat/standalone-pwa-20261023`:

- `PC_WEB_UPSTREAM_URL`: the canonical existing HTTPS connection hub origin.
- `PC_OWNER_TOKEN`: the existing owner connection key, supplied privately.

Redeploy after saving settings. This selects the fixed-hub adapter for `/app/api/` without copying database credentials into the preview. Existing direct-store MCP/worker routes retain their original configuration requirements. A deployment marked READY establishes build readiness; verify real browser/API/device effects separately.

Owner browser login uses the existing connection key. Customer signup and a separate human execution identity are later milestones. The full endpoint map, reference comparison, reconciliation decisions and scoped acceptance are in [the web app report](../../docs/STANDALONE-WEBAPP-2026-10-23.md). Its hosted evidence records actual Mac/Windows effects, offline recovery and reconnect without command replay. Physical iPhone, cloud browser and live desktop streaming remain open.
