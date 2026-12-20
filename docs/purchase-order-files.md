# Purchase order attachments

## QA configuration

The API enables this feature only in non-production environments with
`PO_ATTACHMENT_DIR` set to an existing absolute, canonical directory.
Use a separate directory for each environment and database. Keep it outside
the repository, web root and public shares. Restrict its ACL to the API
service account and backup operators. Use an encrypted volume with hard
link support. The API never accepts a client path or original filename.

Install ClamAV with current signatures and put `clamscan` on the API
service account's trusted PATH. Check signature updates and scanner health
before enabling uploads. An unavailable scanner, timeout, nonzero result,
invalid PDF or encrypted PDF prevents publication. The limit is one PDF
of up to 5 MiB per order. The browser downloads it as purchase-order.pdf.

## Access and retention

Only the current draft owner may upload, read or remove a draft file.
Remove the old PDF before uploading a replacement. Once a draft leaves
editable state the file is read-only to authorized company users, assigned
Sales and Internal Admins. Reordering never copies it. The API records
successful upload, download and removal events without logging contents,
client filenames or paths. If audit storage fails, refresh file status
before repeating a change. Reconcile any missing event against the audit log.

Keep submitted evidence until the owner approves a retention schedule
and any legal holds are cleared. No automated purge is enabled. A deleted
draft may leave an inaccessible file. Reconcile these files and interrupted
.part writes with the order store before any approved cleanup. Back up and
restore the database and directory together. Never reuse a QA directory
after reseeding order IDs.

## Rollout gate

Before production use, approve retention and deletion rules, provision
private durable storage shared by the API instances, verify backup restore,
test AV failure and recovery with the deployed scanner, and review audit
reconciliation. Production remains disabled in the API until that review.
