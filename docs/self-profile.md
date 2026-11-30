# Profile workspace

Issue: #220 / B2B-097. The supplied ProfilePage design is connected at /profile
for the design's supported Customer Admin, Customer User and Sales Staff workspaces.
The self-scoped API also accepts Internal Admin under its existing profile.read
permission; the supplied navigation does not expose a Profile destination for that
workspace.
Contact details and account security use separate submissions. Missing mobile is
shown as empty and internal accounts identify their company context honestly.

All routes require normal authenticated self authority and no query selectors:

- GET /api/v1/profile: id, companyId, displayName, email, mobile, role, status,
  mustChangePassword and opaque version. No credential fields.
- PATCH /api/v1/profile: exact {version, displayName, mobile}. Trimmed name is
  nonempty, at most 160 characters; mobile is null or nonempty bounded text up to
  40 characters. Controls and invalid Unicode are rejected. Stale content returns 409. Email, role, company, status and ERP fields cannot be edited.
- POST /api/v1/profile/password: exact {currentPassword, newPassword}. Current
  proof and the existing replacement-password policy are required. Successful
  rotation returns {requiresLogin:true} and invalidates all old sessions.

Responses are no-store. Bodies, concurrent work and per-account attempts are
bounded. Current lifecycle/credential/session/expiry checks occur after lock waits
and password hashing. JSON operations share the existing recovery coordinator and
fail closed on unresolved application publication. Audits contain identity/action
and outcome only, never contact values or passwords.

No migration is required: SQL mobile is already nullable; JSON mobile is optional.
Old records remain readable. Contact updates preserve all unrelated user fields;
credential publication preserves contacts. JSON retains the existing single-writer
and atomic file publication guarantees. Unknown completion requires reconciliation,
never automatic retry. Unknown password completion requires a new login and may
require the existing recovery flow.

Tests: self-profile, self-profile-locks, web profile and profile-real-api
suites exercise both actual providers, service/HTTP/client composition, conflicts,
wait expiry, credential races, session revocation and interrupted publication.
Browser and complete batch evidence is recorded in the PR.
