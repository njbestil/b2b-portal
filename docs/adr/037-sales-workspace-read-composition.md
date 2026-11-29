# ADR-037: Compose Sales workspace through assigned-customer reads

- Status: Proposed
- Related issue: njbestil/b2b-portal#75

## Context

Assigned customer, assisted draft, private note, confirmation and customer submission producers are merged. Generic customer order reads deliberately deny Sales. The approved Sales flow needs selected order state and draft product labels without bypassing that restriction.

## Options considered

Widen generic tenant reads; infer status/prices in the browser; or reuse the existing assignment-checked Sales customer detail boundary for two selected-record reads. The third option preserves the established role and tenant policy.

## Decision

Add non-draft order-summary and eligible-product-detail reads to the existing Sales detail service/router. Reuse its current profile/assignment checks before and after repository access and safe projections. Connect frontend features through these reads plus existing producer APIs. Keep customer-only confirmation/terms/submission separate. Extend existing React/CSS conventions without a framework or styling migration.

## Consequences and risks

Draft product labels/prices are current browsing information, not the immutable customer-approved submission quote. Separate reads may change between requests; write versions/current backend checks remain authoritative. Draft URLs identify drafts but grant no authority. Unknown write outcomes are not resent automatically.

## Migration / verification

No schema, dependencies or environment changes. Verify actual SQL/JSON sessions, assignment loss, company isolation, draft/item/address changes, private notes, confirmation request/replay, retained customer decisions, safe selected-record reads, malformed DTOs and keyboard/mobile flows. Independent owner review remains pending.
