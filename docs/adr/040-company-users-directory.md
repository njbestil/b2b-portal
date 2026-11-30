# ADR-040: Company Users directory

Status: Proposed for owner review in #219 / B2B-096.

Extend the existing Customer User management capability with a bounded own-company
directory. Customer Admin authority is rechecked inside each selected provider,
including credential-bound session and company eligibility. Do not expand the
generic user-read projection or introduce a caller-selected company.

Reuse existing create/deactivate commands, the JSON security coordinator and SQL
security transaction. The directory explicitly projects name, email, role, status
and recorded first-login requirement; legacy JSON without this information returns
null. No migration or package change is needed. Stable name/ID offset pages may
shift when membership changes; refresh obtains current state.

Keep the current feature-first React/CSS architecture in `features/company-users`,
shared native controls, and a native confirmation dialog. The supplied UsersPage
design includes unsupported activation/reset and last-login fields; these are not
invented. Creation clears the password input on submission and never persists it.
An uncertain write requires refresh before another command, without automatic
replay. No auth policy, provider guarantees or deployment behavior changes.
