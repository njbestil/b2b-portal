# ADR-042: Read-only portal configuration overview

Status: Proposed for owner review in #226 / B2B-100.

The supplied Configuration design shows reference cards with sample counts and
Manage controls. Current cancellation reasons are required bounded free text,
applications do not collect business categories, and in-app delivery uses curated
source definitions. There is no reference-data authoring repository.

Expose those actual policies and observed health through a narrow authenticated
GET capability. Reuse the selected runtime's existing diagnostics service and
Admin permission. Its bounded probe slot is shared with diagnostics. Re-admit the
bearer through the actual selected SQL/JSON session provider before and after
probes, and check hard expiry before publishing the allowlisted response.

Export safe copies of the existing notification definitions and reuse the actual
cancellation validation bound. Keep operational behavior and existing API
contracts unchanged. No store, migration, settings writer, new permission or
dependency is required. Raw environment/probe payloads, credentials and errors
never enter the response.

Use features/portal-configuration with existing React/CSS tokens, native details
for policy content and links to supported review/diagnostics destinations.
Unsupported authoring is labelled honestly. This fulfills the approved frontend
overview scope; future reference-data CRUD requires its own issue and design.
