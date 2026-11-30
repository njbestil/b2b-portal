# Portal Configuration workspace

Issue: #226 / B2B-100. Normal Internal Admin accounts can open /configuration.
Other roles and unauthenticated shell previews cannot read the capability.

GET /api/v1/admin/configuration accepts no query selectors and returns no-store
policy metadata plus observedAt and a fixed health projection:

- Cancellation: required free-text reason and the same maximum-character value
  used by server validation.
- Applications: business category is not currently collected.
- Notifications: actual built-in in-app definitions, copied from the delivery
  source. This is not an editable template repository or email configuration.
- Health: selected storage, PostgreSQL configuration/use and Mock ERP probe
  statuses. No connection strings, hosts, paths, keys or raw errors.

The router uses the existing diagnostics.read authority and the same bounded
diagnostics instance. Actual provider-backed session admission runs both before
and after slow probes, covering current role/status, normal access, credential
binding, revocation and hard expiry. Requests overlapping existing diagnostic
work receive a controlled busy response; timed-out work keeps its existing slot
until settled. There are no write endpoints or automatic polling.

The four reference cards follow the supplied layout with existing tokens and
native disclosure controls. Configuration remains read-only. Health is an
observation, not an order result or an override. Missing ERP configuration and
dependency failures remain visible; the screen never substitutes design samples.

Verification: portal-configuration provider/HTTP and web suites, the existing
diagnostics suite, real production-client integration, affected consumer
regressions and browser/static/build checks. Exact outcomes are recorded in the
review PR. No production deployment, migration or policy mutation is included.
