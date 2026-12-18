# B2B Portal

A wholesale ordering demo for customer buyers, assigned Sales staff, and
Internal Admins. Customers browse account pricing and manage orders. Sales can
prepare assisted drafts for customer review. Internal Admins review applications,
inspect orders, and monitor integrations.

## Demo walkthrough

1. Follow the [local developer guide](docs/local-development.md) to start the web
   app, Portal API, and Mock ERP with an isolated demo dataset. Follow the
   [demo data guide](docs/demo-data.md) to provision local demo accounts.
2. Sign in as a customer and open **Products**. Search by name or SKU, compare
   account prices and selling units, and build a draft with a delivery address.
3. Sign in as assigned Sales and prepare an assisted draft for the customer.
   Open the customer confirmation from its existing workflow and review the
   saved items before deciding. Use the PostgreSQL setup for submission through
   Mock ERP. See the [verified critical journeys](docs/critical-end-to-end.md).
4. Sign in as Internal Admin and inspect **Orders**, **ERP Integrations**, or
   **Configuration**. Company selection and order status help distinguish
   the business record from its ERP handoff.

## Architecture and demo limits

The React app calls the Express Portal API through the local Vite proxy. The API
enforces session, role, company, and Sales assignment scope before reaching its
repositories. The API alone calls Mock ERP over HTTP. Mock ERP supplies synthetic
catalogue, order, fulfillment, cancellation, and invoice data.

PostgreSQL is preferred when configured and ready at startup. Otherwise the API
selects JSON for that process. JSON needs an explicitly populated directory and
one online writer process. It supports catalogue, drafts and supported assisted
order review flows. The end-to-end submission journey uses PostgreSQL.
See [storage selection](docs/adr/002-startup-storage-selection.md) and
[JSON storage](docs/json-storage.md).

Mock ERP has a normal acceptance path, transient failures such as service
unavailability or timeout, and business rejections such as credit hold or
insufficient stock. The [scenario guide](docs/mock-erp-failures.md) explains how
the test harness selects outcomes, and [integration verification](docs/erp-integration-tests.md)
describes how to run the relevant checks locally.

## Portfolio screenshots

These screens were captured from a local demo using synthetic records.

![Customer catalogue showing account prices, selling units and availability](docs/screenshots/customer-catalog.png)

![Company profile showing editable portal contacts and a read-only commercial account panel](docs/screenshots/company-account.png)

For a fresh local environment, follow [the local developer guide](docs/local-development.md):
native Web/API/Mock ERP, explicit disposable JSON seed, optional Docker Compose
PostgreSQL, health checks, repeat startup and safe shutdown. Service startup alone
does not seed data, configure authentication or provision accounts.

## Build

Use Node.js 24 LTS and npm 11. From the repository root:

```sh
npm ci
npm run build
```

The root build runs every workspace build and returns failure if any build fails. The web build
type-checks the React entry point and bundles it with Vite. The services compile
TypeScript into runnable JavaScript. Shared packages emit JavaScript and type
declarations. Generated outputs are written to each workspace's `dist/` directory
and are ignored by Git.

## Workspaces

| Directory             | Package                  | Purpose                                            |
| --------------------- | ------------------------ | -------------------------------------------------- |
| `apps/web`            | `@b2b-portal/web`        | React/TypeScript shell, routing, and design system |
| `apps/api`            | `@b2b-portal/api`        | Minimal Express/TypeScript API entry point         |
| `apps/mock-erp`       | `@b2b-portal/mock-erp`   | Minimal Express/TypeScript Mock ERP entry point    |
| `packages/contracts`  | `@b2b-portal/contracts`  | Shared API response types                          |
| `packages/validation` | `@b2b-portal/validation` | Reserved shared validation module                  |
| `packages/config`     | `@b2b-portal/config`     | Shared server environment validation               |

The validation package is a placeholder. The config package
exposes server environment validation through `@b2b-portal/config/server`;
keep that Node-only entry point out of browser code.

To build an individual workspace, use its package name:

```sh
npm run build --workspace=@b2b-portal/api
```

### Start the local development stack

After running `npm ci`, copy `.env.example` to `.env` at the repository root if
you need local configuration. Start all three services from one terminal:

```sh
npm run dev
```

The command builds the API and Mock ERP, then starts both services and the Vite
development server. By default the web app opens at `http://127.0.0.1:5173/`,
with the API on port 3000 and Mock ERP on port 3001. The web app proxies `/api`
to the configured API port, and the API uses the local Mock ERP when
`ERP_BASE_URL` is empty. Press Ctrl+C to stop all three. Restart the command
after editing API or Mock ERP code. To choose a web port, run
`npm run dev -- --port 5207`.

To start either service separately after building, use:

```sh
npm start --workspace=@b2b-portal/api
npm start --workspace=@b2b-portal/mock-erp
```

Their root responses are available at `http://127.0.0.1:3000/` and
`http://127.0.0.1:3001/`. Run the web shell locally with:

```sh
npm run dev --workspace=@b2b-portal/web
```

Or preview the built web app with:

```sh
npm run preview --workspace=@b2b-portal/web
```

See [the web README](apps/web/README.md) for routes, design-reference scope,
and static-host routing requirements. Operational login and catalog flows require
the configured API; any design role preview is not authorization.

## Environment configuration

Both service start commands use Node 24's built-in `.env` loader to read the
root `.env` file. Shell/deployment variables take precedence. The file is
optional when the required variables are already supplied by the environment.

| Variable        | Required by   | Accepted values                        | Example       |
| --------------- | ------------- | -------------------------------------- | ------------- |
| `NODE_ENV`      | Both services | `development`, `test`, or `production` | `development` |
| `API_HOST`      | API           | IP address or `localhost`              | `127.0.0.1`   |
| `API_PORT`      | API           | Integer from 1 to 65535                | `3000`        |
| `MOCK_ERP_HOST` | Mock ERP      | IP address or `localhost`              | `127.0.0.1`   |
| `MOCK_ERP_PORT` | Mock ERP      | Integer from 1 to 65535                | `3001`        |

Each service validates its own required settings before opening a listener.
Missing, blank, or invalid settings cause exit code 1 with variable names and
validation rules, never the supplied values. There are no implicit defaults.
The example preserves the original loopback listeners; use an explicit bind
address such as `0.0.0.0` when the deployment requires it.

The API optionally consumes `DATABASE_URL` and bounded pool settings described in
[PostgreSQL infrastructure](docs/postgresql.md). Without a URL, database-free
startup remains supported. The Web dev/preview server uses the server-only
`PORTAL_API_PROXY_TARGET` environment variable to route `/api` to the API
(default `http://127.0.0.1:3000`); it is not a browser credential or Web build setting.
The optional backend-only `ERP_BASE_URL` connects the ERP gateway to the Mock ERP;
see [ERP gateway configuration and scope](docs/erp-gateway.md). Authentication
settings belong to their consuming feature. Keep real `.env` files untracked;
only `.env.example` is committed.

The backend [credential verifier](docs/login.md) checks active users with salted
password hashes and private audit events. Explicitly configured
[Bearer sessions](docs/sessions.md) compose login, refresh and current-user
validation over the selected provider. Seed accounts stay disabled.

## API response conventions

The portal API returns JSON success responses with a `success` discriminator,
the route's `data`, and a server-generated `requestId`:

```json
{
  "success": true,
  "data": { "service": "b2b-portal-api" },
  "requestId": "e15a9830-a8f1-466c-9542-8560faec73c4"
}
```

Errors use the same discriminator and request ID with a public code/message:

```json
{
  "success": false,
  "error": { "code": "NOT_FOUND", "message": "Route not found." },
  "requestId": "e15a9830-a8f1-466c-9542-8560faec73c4"
}
```

HTTP status codes remain meaningful (for example 200, 400, 404, or 500). Every
request gets a new UUID in the `X-Request-Id` response header, matching the JSON
body. Incoming request-ID headers are ignored. HEAD responses have no body;
their request ID remains available in the header. Streaming responses that
have already started cannot be replaced with a JSON envelope.

Shared `ApiSuccess<T>`, `ApiFailure`, and `ApiResponse<T>` types are exported
from `@b2b-portal/contracts`. Routes use `sendSuccess` from `apps/api/src/http.ts`.
They can throw `HttpError(statusCode, code, publicMessage)` for intentionally
public HTTP errors; never pass an internal error message into that constructor.
Unexpected server failures return a generic 500 without stacks or internal fields.
JSON parsing errors and unmatched routes use the standard error envelope too.

`createApp` installs request IDs and request logging before the JSON parser, then routes, a JSON
404 handler, and the final error handler. Express 5 forwards rejected route
promises to that handler. The separate Mock ERP retains its external response
format.

## API logging and health

The portal API writes one JSON object per line: info/warn records to stdout,
error records to stderr. Records include an ISO timestamp, level, event, and
service. Startup success and configuration/listener failures are logged;
invalid configuration diagnostics contain only variable names and rules.

Each completed HTTP request logs its server-generated request ID, method,
status code, and elapsed milliseconds. 4xx responses are warnings; 5xx responses
are errors. A disconnected response logs a warning with `outcome: "aborted"`
and no misleading status code. It is logged only once. URLs (including path
parameters and queries), headers, bodies, raw error messages, and stacks are
not logged. There are no transactions yet; transaction correlation belongs
with the future transaction workflows, not a client-supplied header.

`GET /health` (also `HEAD`) reports API, storage, and ERP state. It is a
readiness diagnostic, not just a process-liveness check:

- HTTP 200: `success: true`, with the health report in `data`; all components are up.
- HTTP 503: `success: false`, error code `SERVICE_NOT_READY`, with the report in
  `error.details`. The API is up, but at least one dependency is not ready.

For example, an unseeded JSON store with ERP unconfigured returns:

```json
{
  "success": false,
  "error": {
    "code": "SERVICE_NOT_READY",
    "message": "Required dependencies are not ready.",
    "details": {
      "status": "degraded",
      "api": { "status": "up" },
      "storage": { "status": "down", "provider": "json" },
      "erp": { "status": "unconfigured" }
    }
  },
  "requestId": "e15a9830-a8f1-466c-9542-8560faec73c4"
}
```

Storage/ERP statuses are `up`, `down`, `timeout`, or `unconfigured`. Without
`DATABASE_URL`, startup selects JSON. Configured/reachable PostgreSQL is preferred;
otherwise JSON is selected once for the process. `storage.provider` exposes that
choice. Selected SQL readiness checks current repository schema; JSON readiness
validates the six existing files. Missing/corrupt data or a missing schema reports
down, without changing provider. Without `ERP_BASE_URL`, ERP is `unconfigured`.
With a URL, the gateway checks the Mock ERP's `/mock-erp/v1/health` endpoint. Both
dependencies must be configured and available for overall readiness to be 200;
otherwise it remains 503. Availability does not establish business-data readiness.
See [startup storage selection](docs/adr/002-startup-storage-selection.md) for
`JSON_DATA_DIR`, startup deadlines and the no-runtime-failover policy. Startup
does not seed JSON data or run migrations. Do not configure
`/health` as a restart/liveness trigger while required integrations are absent.

`SIGINT`/`SIGTERM` stop the HTTP listener, drain active requests, then close the
selected or retiring storage. Repeated shutdown requests reuse the same cleanup. The 10-second
deadline forces connection closure and exit code 1 if cleanup hangs; errors produce
redacted structured events. See [pool lifecycle and verification](docs/postgresql.md).

Adapters supply read-only `healthChecks.storage` and
`healthChecks.erp` probes to `createApp`. A probe receives an `AbortSignal` and
resolves `true` only when usable. Checks run concurrently on every health
request, with a 1000 ms deadline per dependency (overridable through
`healthTimeoutMs` in the app factory). Missing probes are unconfigured;
false/invalid results and thrown/rejected errors are down. A deadline reports
timeout and aborts the probe; adapters must honor the signal to stop their
underlying I/O. Only the selected provider name is exposed, never database URLs,
JSON paths or exception text.
Health reports are not cached (`Cache-Control: no-store`) and produce a
`health.checked` JSON log with the same request ID. Shared `HealthReport` and
`HealthResponse` types are exported from `@b2b-portal/contracts`.

## Shared tooling

Run these commands from the repository root:

| Command                | Purpose                                                                     |
| ---------------------- | --------------------------------------------------------------------------- |
| `npm run build`        | Build all six workspaces                                                    |
| `npm run typecheck`    | Type-check all six workspaces; services first build their config dependency |
| `npm run lint`         | Check JavaScript and TypeScript with ESLint; warnings fail the check        |
| `npm run lint:fix`     | Apply available ESLint fixes                                                |
| `npm run format:check` | Check formatting with Prettier                                              |
| `npm run format`       | Apply Prettier formatting                                                   |
| `npm test`             | Build all workspaces and run environment, API, and web shell tests          |
| `npm run check`        | Run formatting, linting, type checks, builds, and tests in sequence         |

Every workspace also exposes `build`, `typecheck`, `lint`, `lint:fix`, `format`,
and `format:check`. Target any of them with `--workspace`, for example:

```sh
npm run typecheck --workspace=@b2b-portal/web
npm run lint --workspace=@b2b-portal/api
npm run format:check --workspace=@b2b-portal/contracts
npm test --workspace=@b2b-portal/api
```

All workspace TypeScript configurations extend `tsconfig.base.json`. It owns
the strict compiler defaults, ES2022 target, and NodeNext module settings.
Workspaces retain their own input/output paths. The web app overrides the
module settings for Vite and includes DOM libraries; services opt into Node
types, as does the server config package. Contracts and validation have no
ambient platform types. Service build/typecheck commands build their shared
dependencies first, so they also work from a clean checkout.

ESLint uses the recommended JavaScript and TypeScript rules, Node/browser
globals in their respective apps, and React Hooks rules in the web app.
Prettier owns formatting, using its defaults with LF line endings. ESLint's
formatting rules are disabled through `eslint-config-prettier`. Generated
`dist/`, `node_modules/`, and `coverage/` directories are ignored by both tools;
Prettier also ignores the npm-generated lockfile. Workspace formatting commands
explicitly use the root ignore file, including when run from a workspace directory.

TypeScript is pinned to 6.0.3 to stay within the supported range of
`typescript-eslint` 8.72.1 (`>=4.8.4 <6.1.0`). Keep those dependencies compatible
when upgrading; use `npm ci` to install the committed lockfile.

The API's initial company/user/catalog/order repository contracts and injected
application query services are documented in [the API README](apps/api/README.md).
They are backend-only read ports, not concrete storage adapters or new HTTP routes.

PostgreSQL schema changes use the explicit [migration runner](docs/migrations.md):
`npm run migrate --workspace=@b2b-portal/api`. Nothing migrates during API startup.
The initial MVP schema is included; applying it still requires an explicitly
reviewed and authorized database target.

The API's [JSON storage engine](docs/json-storage.md) implements its existing read
repository ports using separate validated entity/cache files. B2B-012 composes
those ports or their PostgreSQL counterparts once during startup. Use the explicit
[local demo seed/reset command](docs/demo-data.md) to populate a dedicated disposable
target. A new JSON directory is intentionally unready until populated; startup never seeds it.
