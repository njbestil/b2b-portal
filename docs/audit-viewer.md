# Admin audit viewer

Issue #94 / B2B-082 adds `GET /api/v1/admin/audit-logs` and the `/audit-logs` workspace. A normal Internal Admin session is required. Both providers revalidate current account, credential-bound session and access expiry at the read boundary. No append, update, delete, export or migration-history operation is exposed.

Exact filters: `actorUserId`, `actorRole`, `action`, `companyId`, `targetType`, `targetId`, inclusive canonical UTC `from`/`to`. Defaults: offset 0, limit 20; maximum offset 100000, limit 100. Unknown, repeated, malformed or reversed filters fail with 400. Results contain items, total, offset and limit, ordered by timestamp descending then ID ascending. Empty/out-of-range pages retain the matching count. Changes between pages can change counts; this is not a retained snapshot cursor.

The DTO contains only validated audit IDs, actor role, action, target, timestamp and the existing curated metadata allowlist. User emails/passwords, session tokens, ERP payloads, freeform reasons and migration records are never joined or returned. SQL uses parameterized predicates and a bounded page/count statement. JSON reads under the shared security/recovery coordinator, rejects non-files/symlinks, duplicate identities and malformed records, and limits the private audit file to 10 MiB. Storage failure remains unavailable; no provider switch occurs.

The UI follows the supplied design's governance filters and audit table with native disclosures for inspection. Filter dates are explicitly UTC; displayed timestamps use the browser locale. Loading/error/empty states, refresh, bounded pagination and labelled controls are included. No new dependencies, migrations or configuration.
