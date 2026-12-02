# ADR-045: Cookie-backed browser session restoration

## Context

Issue [#234](https://github.com/njbestil/b2b-portal/issues/234): a page reload erased
the frontend's memory-only proofs and redirected a valid session to login. On
2 December 2026 the Project Owner approved HttpOnly-cookie restoration. This
extends browser transport while retaining ADR-004's credential-bound sessions,
rotating opaque proofs, absolute expiry and server-side revocation.

## Decision

Keep existing authentication routes and Bearer clients. The portal explicitly
opts into browser transport with `X-Portal-Session: browser`. The API delivers the
refresh proof only in a host-only HttpOnly SameSite=Strict cookie; access tokens
remain memory-only. JSON responses in this mode never disclose refresh tokens.
No schema, new service, CORS policy or dependency is required.

Use Secure cookies by default. The entry point permits HTTP cookies only for
loopback hosts in non-production mode. Require same-origin hosting; reject foreign
Origin/Fetch Metadata and simple request content types. The custom header adds a
preflight boundary without trusting forwarded headers. Browser refresh accepts
only an empty object and uses the cookie, preventing body proof substitution.

Bootstrap the page once through the existing refresh service before route
admission. Preserve current role/company validation and first-login restrictions.
Use Web Locks to coordinate cookie requests between supported browser tabs, plus
the existing per-client single-flight refresh. Reject invalid sessions and show a
retryable error on uncertain transport outcomes. Successful browser logout clears
the cookie and revokes the current cookie-bound session using the same service.

## Alternatives and consequences

Persisting tokens in JavaScript-readable storage would expose the durable refresh
proof to page scripts; it is not used. Moving every business endpoint to cookies
would broaden CSRF and API changes; business authorization stays Bearer-based.

API/frontend must share a public HTTPS origin in production and preserve the
original Host through the gateway. A local loopback exception supports the owner
demo. Cookie expiry does not slide. Browsers without Web Locks retain fail-closed
concurrent refresh behavior. Server failure may make logout uncertain; the UI
does not claim confirmed revocation in that case.

## Verification

HTTP tests cover cookie privacy/flags, rotation, logout, hard expiry, restrictions,
disabled accounts, CSRF rejection and legacy clients with JSON and PostgreSQL.
Client tests cover bootstrap coalescing, pending/error admission, anonymous state,
late-response rejection and expired-access logout. Real Chrome checks cover all
four roles, retained deep routes, reload, concurrent tabs and logout/reload.
These checks are engineering evidence; final merge and human UAT remain pending.

Security references: [MDN Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)
and [OWASP CSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).
