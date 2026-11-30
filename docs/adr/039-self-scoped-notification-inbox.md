# ADR-039: Self-scoped notification inbox

Status: Proposed for owner review in #93 / B2B-081.

## Context

Notification creation and recoverable delivery are merged. The notification center
requires authenticated listing, persistent read/unread state and record navigation.
The append-only creation capability cannot authorize a browser inbox. JSON delivery
and application decisions already share a single notification writer queue.

## Decision

Add a separate inbox repository/service/router capability to the selected runtime.
All normal authenticated roles can operate on **their own recipient ID only**;
this grants no cross-user or business-record access. Existing account/session and
company eligibility checks apply inside each provider operation. No schema or
authentication-policy migration is needed.

Preserve creation port semantics and deterministic delivery identities. SQL inbox
operations use existing security transactions; JSON inbox publication reuses the
existing writer instance/queue under the security/recovery coordinator. Read marks
are idempotent, preserve first-read time and cannot overwrite concurrent delivery.

Return bounded, validated projections with whitelisted local destination routes.
Current membership/assignment gates link availability; destination APIs remain the
authority. Extend the existing customer history screen with an authorized direct
record route so notification links do not depend on the order being on page one.
Use the existing feature-first React/CSS architecture and native controls.

## Alternatives and consequences

Extending trusted creation into a public generic repository would mix recipient
selection with self-service authority. A separate JSON writer could lose notices
or read marks during concurrent publication. Both are avoided by the separate port
and shared queue. A new inbox framework, schema, distributed queue or polling badge
is unnecessary for this acceptance criterion.

Offset pages may change as delivery occurs. Mark-all covers current publication,
not future notices. Historical messages survive later target-access loss; their
links do not. User-creation navigation uses existing company account context rather
than inventing a user-detail page. JSON retains its single-process and 10 MiB limits.
No production deployment or provider guarantees change. See `notification-center.md`
for the HTTP contract and verification scope.
