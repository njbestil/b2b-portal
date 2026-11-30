# Internal Admin Orders workspace

Normal Internal Admin accounts can inspect /orders. Preview personas and other
roles do not use the global capability. Customer and Sales routes are unchanged.

GET /api/v1/admin/companies/:companyId/orders accepts offset, limit (1–100),
search (literal normalized order number), status (including DRAFT), from and to
(inclusive UTC creation dates). Offset is bounded to 100000. The UI requests 20.
Ordering is createdAt descending, then ID ascending; total counts all matches.
GET the same path plus /:orderId returns the selected company's order only.
Both are no-store. Unknown selectors and malformed IDs/filters fail closed.

The detail includes actual business/integration states, creator context, recorded
creation time and either a validated immutable submission snapshot or current
unsubmitted saved quantities/delivery. Missing legacy evidence is explicit. No
VAT, current repricing, inferred progress or transition dates are synthesized.
Current product references deliberately remain IDs; immutable names/UOM/prices
appear only in the submission record. Internal notes and retries stay in their
existing protected workflows; inspection has no write endpoint.

Links from Dashboard use /orders?companyId=UUID&orderId=UUID. The selected detail
remains company scoped even when filters/page do not contain it. Changing company
clears the selection. Refresh list and detail independently when reviewing.

SQL locks current Admin account/session state around inspection and JSON shares
the online security coordinator. Lifecycle, normal access, credential binding,
revocation and hard expiry are checked before disclosure. Neither backend is
reselected after startup or on query failure. No migration/dependency is added.

JSON/PostgreSQL provider/API, production client, selector/DTO/render and browser
checks are recorded in the review PR. Independent owner review remains required.
