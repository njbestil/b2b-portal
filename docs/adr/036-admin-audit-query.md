# ADR-036: Separate Internal Admin audit query capability

- Status: Proposed
- Related issue: njbestil/b2b-portal#94

## Context

Append-only audit producers and their safe metadata contract are merged. The approved Admin viewer needs a read API while retaining append-only semantics and private storage.

## Options considered

Expose repositories/files directly; expand the append port; or add a separate bounded, authorized query capability. The separate capability preserves producer contracts and supports both selected providers.

## Decision

Use an Internal Admin-only query service/port with current provider authority checks, exact filters and a safe projection. Keep the existing append port unchanged. The HTTP read API returns bounded pages and matching counts; no export or mutation is added. Extend the existing feature-first React/CSS architecture without a stack migration.

## Consequences and risks

Reads briefly share existing account/session authority locks. Offset paging is not snapshot isolation between requests. Large JSON audit files become unavailable rather than allocating unbounded memory. This remains a single-process JSON demo provider.

## Migration / verification

No schema/configuration/dependency changes. Verify actual SQL/JSON filtering, counts, projection, current authority loss, HTTP permissions/validation, and keyboard/mobile inspection. Owner review remains pending; this proposal does not authorize widening roles.
