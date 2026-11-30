# ADR-041: Self-profile and normal password change

Status: Proposed for owner review in #220 / B2B-097.

Add a self-only profile capability for existing normal authenticated workspace
roles. Its identity comes from the admitted actor, with current account/company,
role/membership, credential-bound session and access expiry checked inside each
provider operation. No caller-selected identity or new cross-user permission.

Read contact and read-only account context; update only displayName/mobile using
an opaque content version. Version comparison and publication share SQL account
locks or the existing JSON security coordinator. The version hashes only the public
profile projection, never credential material. An identical restored representation
has the same version, consistent with content-based conditional updates.

Reuse the existing nullable SQL users.mobile column (migration 0003) and optional
JSON mobile property. Missing values project as null; clearing removes the JSON
property. Existing credential/account writers preserve contact fields. No additive
migration, schema reset or dependency change is necessary.

Normal password change uses a separate command from first-login/reset. Verify the
current password privately and apply the existing replacement policy. After hash
work, recheck authority and expected credential under provider locks. Reuse existing
credential publishers to invalidate all old proofs even if JSON cleanup is
interrupted. Audit failures and ambiguous writes cannot be claimed as rollback.

Keep feature-first React/CSS in features/profile and existing native form controls.
Contact and security submissions are separate, clear password fields on submission,
and never replay writes. Confirmed or uncertain credential publication clears the
originating browser session and requires login; late results cannot clear a newer
login. Email, role, company and status remain read-only. No production changes.
