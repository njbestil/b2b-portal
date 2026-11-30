# Company Users workspace

Issue: #219 / B2B-096. Normal Customer Admin accounts use `/users` to read their
company's Customer Admin and Customer User accounts, create Customer Users with a
temporary password, and explicitly confirm eligible Customer User deactivation.
Admin/self/foreign-company accounts are never management targets. Deactivated
accounts retain history. Activation and access-reset actions are not offered.

`GET /api/v1/customer-users?offset=0&limit=20` accepts only canonical integer offset
(0–100000) and limit (1–100). Its no-store response contains items, total, offset
and limit. Items contain only id, companyId, displayName, email, role, status and
mustChangePassword (nullable for unrecorded legacy data). Existing POST commands
and their restrictions are unchanged. Unknown or repeated query selectors fail.

The screen uses the supplied UsersPage layout, existing tokens, a horizontally
scrollable native table and labelled form fields. First-sign-in state replaces the
unavailable last-login value. Errors require refresh before another write; refresh
does not replay a request. Temporary passwords are cleared from the field when
submitted and are never stored in browser storage, URLs or returned projections.

Verification lives in the existing Customer User provider suite and the new
`company-users` web/unit and real API integration suites. They exercise actual
JSON/PostgreSQL providers and the production browser client, including first-login
credential replacement, access revocation, scope denials and uncertain creation.
Review evidence and browser results are recorded in the linked PR.
