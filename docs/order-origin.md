# Order creation evidence

Apply migration 0012 before serving API traffic. The creation record is written together with the draft, including the authenticated creator, original version and creation time. A reorder records its own channel. Missing origin means unknown. Never copy this private record into customer projections, notifications or public audit metadata.

Staff clients send source, optional poReference and internalRemarks when creating drafts. Other requires remarks. Customer clients can send poReference only. Deploy staff clients with this API.

## Rollback

Stop writes and back up both stores. For PostgreSQL roll the application back leaving the nullable column intact. Only after archiving all populated records and verifying restoration may an operator drop creation_origin. For JSON restore the pre-upgrade backup in an isolated location and reconcile later records before switching. Older writers cannot safely round-trip the added field. Never reset live orders.
