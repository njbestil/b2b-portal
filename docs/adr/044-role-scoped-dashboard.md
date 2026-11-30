# ADR-044: Role-scoped operational Dashboard

Status: Proposed for owner review in #224 / B2B-098.

First-page APIs cannot provide truthful aggregate counts. Add a read-only summary
port and no-selector GET /api/v1/dashboard. SQL checks current account/session
under the existing security lock boundary and scopes one aggregate statement;
JSON uses the shared coordinator and checked assignment file. Both check normal
access, credential binding, current company/assignment and expiry inside reads.

Customer scope is its active company; Sales scope is currently active companies
with an eligible primary assignment; Admin scope is all portal companies.
Four role-specific cards count complete persisted sets. Open means pending
confirmation, submitted, confirmed or fulfilling. Completed means delivered.
ERP exceptions mean FAILED or RETRYING technical states. Counts are all-time,
not daily, trends, financial totals or a recent-page count. Admin pending counts
mean company records with PENDING status, not a claim of complete review evidence.

Return at most six recent non-draft orders and five attention records (pending
confirmation or ERP exceptions). These are navigation aids, never commands or
proof that the viewer may decide a customer confirmation. Existing destination
workflows perform their own current checks. Omit invented frequent purchases,
contacts, credit figures, delivery promises and financial aggregates.

Follow the supplied metric-card, recent-orders table and attention-panel layout.
Retain unauthenticated Foundation preview separately. Use native links/refresh,
loading/error/empty states, shared tokens and a contained mobile table.
Admin links use the #225 contract /orders?companyId=UUID&orderId=UUID; merge
Admin Orders PR #228 before this Dashboard PR. Configuration is independent.
