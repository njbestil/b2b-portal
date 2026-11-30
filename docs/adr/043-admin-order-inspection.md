# ADR-043: Internal Admin order inspection

Status: Proposed for owner review in #225 / B2B-099.

Existing tenant summaries omit saved detail and the customer history capability
does not admit Admin. Add a read-only Admin port with bounded company lists and
detail. Reuse accounts.status.read and the existing current Admin admission;
SQL holds account/session locks, JSON uses the shared security coordinator.
Both check current authority and hard expiry inside the operation and before
returning. No lifecycle or mutation authority is added.

Submitted data uses the existing checked immutable snapshot projection and
retained customer approver rule. Current unsubmitted items expose only saved
product IDs and quantities, plus a company-checked delivery selection. They are
not repriced or joined to mutable product names. Legacy missing evidence remains
absent. Creator context never includes email, credentials or unrelated company data.

Use the supplied Orders list/detail layout with native company/status/date
controls, bounded paging, safe links and contained tables. No sample amounts,
transition dates, Admin editing or impersonation controls.

Dashboard deep link: /orders?companyId=UUID&orderId=UUID. Reject duplicate/orphan
selectors. This PR is independent of Configuration. Merge Admin Orders before the
Dashboard companion to make its Admin recent-order destinations available.
