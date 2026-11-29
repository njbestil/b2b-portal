# Notification center

B2B-081 / #93 connects `/notifications` to the current authenticated user's inbox.
The workspace follows the supplied design's heading, notice list, read distinction
and mark-all action using existing React components and CSS tokens. Read/unread
filters, bounded pages, explicit refresh, per-notice read/unread controls and
loading/error/empty states work without treating the role preview as identity.

`GET /api/v1/notifications` accepts only `state=all|read|unread`, `offset` (0–100000)
and `limit` (1–100, default 20). Newest creation time then ascending ID determines
order. The response has `items`, filtered `total`, inbox-wide `unread`, `offset`
and `limit`. Items contain ID/type/title/message/creation/read timestamps and an
optional application-local `href`/`targetLabel`; no recipient selector, credentials
or business-source payload is exposed. Offset pages are not retained snapshots.

`PATCH /api/v1/notifications/:id` accepts exactly `{ "read": true|false }`.
`POST /api/v1/notifications/read-all` accepts exactly `{}`. Both return
`{ "updated": true }`. They select the recipient from current session authority,
never request input. A missing or other user's ID has the same 404. Repeated marks
preserve the first read time; marking unread clears it. Mark-all covers notices
present at its publication point; subsequently delivered notices remain unread.
No notice content, identity or creation timestamp changes. All routes are no-store,
with bounded JSON bodies, rejected compressed encodings, normal-access
authentication and existing request limits.

Both providers check current account, company lifecycle, credential-bound session,
role/membership, first-login restriction and access expiry inside their operation.
SQL uses the existing account/session transaction locks and a three-second statement
timeout. JSON uses the shared security/recovery coordinator and the **same writer
instance/queue** as application decisions and business delivery. Atomic read-state
publication checks expiry immediately before rename; append/replay preserves it.
The private notification file remains bounded at 10 MiB and malformed or duplicate
records refuse reads and mutations. JSON still requires one process per directory;
no distributed writer or durable ephemeral-host guarantee is introduced.

Links use existing authorized destinations: customer confirmation review, direct
customer order history details, assigned Sales order details, and the current
company account. User-creation notices use the associated company account context;
this issue does not introduce a user-record workspace. Missing/ineligible targets
or lost assignments leave historical notices readable without a link. Destination
APIs reauthorize on navigation; a notice/link is never proof of access. URLs are
built from validated IDs and whitelisted local routes, never stored freeform URLs.

Uncertain mutations require a fresh read before another state change; the client
does not automatically replay them. Read updates are separate from opening a record.
The current notification page owns the unread count; no speculative header badge,
push delivery, email, business/ERP retry or background browser polling is added.

Run the focused provider/HTTP suite in `apps/api/test/notification-inbox.test.mjs`
with `B2B_TEST_MIGRATIONS_DATABASE_URL`, the web client/markup suite
`apps/web/test/notifications.test.mjs`, the existing notification/delivery and
authorization/repository suites, then the root checks. Use a disposable database.
