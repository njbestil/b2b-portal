# Render demo release preflight

Issue #104 tracks the deployment. Issue #105 tracks verification of the hosted
JSON demo. Select the Render workspace, service names, region, and persistence
plan before provisioning. Confirm the exact release commit when the MVP
acceptance checks are complete.

## Service and routing requirements

Use the repository root as the build root and Node.js 24 with npm 11. Keep build
dependencies available through compilation.

| Component | Build after `npm ci` | Publish or start |
| --- | --- | --- |
| Static frontend | `npm run build --workspace=@b2b-portal/web` | Publish `apps/web/dist` |
| Portal API | `npm run build --workspace=@b2b-portal/api` | `npm start --workspace=@b2b-portal/api` |
| Mock ERP | `npm run build --workspace=@b2b-portal/mock-erp` | `npm start --workspace=@b2b-portal/mock-erp` |

Run both services on `0.0.0.0` and match their application port variables to
their assigned listening ports. Place Mock ERP behind private networking and
set the API's `ERP_BASE_URL` to the private service's base path
`/mock-erp/v1`. Set signing material only on the Portal API using the
configuration names in [.env.example](../.env.example).

The built frontend sends requests to relative `/api/v1/` URLs. Confirm a
same-origin HTTPS gateway or equivalent forwarding before deploying the static
site. The gateway must forward API methods, query strings, bodies,
Authorization headers, and response codes to the Portal API. Serve
`index.html` for frontend routes such as `/orders` after API path matching.
Vite's preview proxy is for local development. Render's documented SPA
rewrite covers frontend routes. Verify API forwarding separately against the
chosen gateway, including the effect of proxying on the API's existing
per-peer rate limits.

## JSON demo acceptance for #105

- Run a single Portal API instance with `DATABASE_URL` unset. Configure
  `JSON_DATA_DIR` and provision a dedicated synthetic dataset using
  [the demo data guide](demo-data.md). Keep all writers stopped during an
  offline seed or reset. For persistence across deploys, configure an approved
  service disk. Render mounts persistent disks at runtime, outside build and
  pre-deploy commands.
- Record the service URLs, release SHA, and HTTP health results. Verify API
  `/health` reports `storage.provider=json` with storage and Mock ERP up.
- Open a direct frontend route and sign in with an authorized synthetic
  account. Confirm dashboard, catalogue and draft reads. Create and reopen a
  disposable draft, then verify another company cannot read it. Run the
  supported assisted review flow. PostgreSQL is required for the full
  submission journey described in [critical end-to-end](critical-end-to-end.md).
- If the approved setup promises persistence, check the saved draft after an
  approved restart. Record the chosen persistence behavior and any unavailable
  workflows alongside the results.
- Retain the previous deploy reference and back up the JSON store before
  changes affecting persisted data. A code rollback does not restore disk
  contents. Use the service dashboard and the deployment owner's approved
  recovery procedure if smoke checks fail.

References: [Render static sites](https://render.com/docs/static-sites),
[SPA rewrites](https://render.com/docs/redirects-rewrites), and
[persistent disks](https://render.com/docs/disks).
