# ADR-038: Recover business notifications from retained sources

- Status: Proposed
- Related issue: njbestil/b2b-portal#92

## Context

The notification creation port and feature producers are merged. Several business operations commit across separate boundaries; ERP operations must never be repeated to repair notice delivery. Existing immutable decisions, audits, submission snapshots/linkage and cancellation identities provide recoverable source records.

## Options considered

Best-effort post-response hooks can lose notices on interruption. A new broker/outbox infrastructure would expand MVP scope. A bounded in-process source sweep with stable idempotent notice identities reuses committed state and existing provider contracts.

## Decision

Add a private business-notification source port and pure recipient/template projection. Deliver at most 50 sources per page using the existing notification model/validation and an idempotent append command. Hold current authority in each provider boundary; preserve existing content/read state on replay. Start/drain one pump with API lifecycle. Keep normal application notices compatible with their existing retained decision effect and legacy notice identities. See `docs/business-notifications.md` for the exact recipient matrix and delay rule.

## Consequences and risks

There is eventual in-app delivery while this process runs, with no ERP retry or public event submission capability. SQL pages are atomic; JSON partial pages recover by identity. Large/corrupt JSON files remain unavailable. Cursor state is in memory; retained business sources and IDs are durable only to the selected provider's existing guarantees. Scans revisit history and do not provide an enterprise latency guarantee. Producer events that were never retained remain producer-reconciliation work. Already-delivered notices remain history, and destination authorization is separate.

## Migration / verification

No migrations, dependencies, configuration or production-provider changes. Verify actual SQL/JSON producers, application recovery/legacy compatibility, user creation, assisted decisions, actual Mock acknowledgement/cancellation, delay threshold, current recipient scope, partial failure/restart/read-state preservation, bounded pagination, safe logs and real API-process startup. Owner review remains pending; this proposal is not independent approval.
