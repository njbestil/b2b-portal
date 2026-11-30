# Connected Dashboard

Normal signed-in accounts use GET /api/v1/dashboard with no selectors. Other
identity/company/role/page parameters are rejected. The response is no-store and
contains observedAt, scope, own companyId (customers only), four role-specific
metrics, at most six recent non-draft orders and five latest attention orders.
There are no writes, implicit approvals, ERP calls or automatic polling.

Scope is the active own company for Customer Admin/User, currently active
primary-assigned companies for Sales, and all portal companies for Internal
Admin. Assignment activation, primary status, end time and creation time use the
same eligibility as the Sales directory. Ambiguous assignments fail closed.
Current account/company eligibility, normal access, credential-bound session,
revocation and hard expiry are checked inside actual provider operations. SQL
locks account/session state; JSON uses the shared online coordinator. Counts and
bounded lists derive from the same scoped snapshot, not a first page API.

Metrics count current status over all recorded dates:

- Customer: open, fulfilling, pending confirmation, delivered.
- Sales: active assigned companies, open, pending confirmation, ERP exceptions.
- Admin: active companies, pending company records, all orders (including drafts),
  ERP exceptions. Pending company status alone does not assert complete application
  review evidence; the existing review workflow checks each record.

Open means PENDING_CUSTOMER_CONFIRMATION, SUBMITTED, CONFIRMED or FULFILLING.
Completed means DELIVERED. ERP exceptions mean FAILED or RETRYING integration
states. Recent/attention lists exclude drafts and sort creation descending then
ID ascending; attention matches pending confirmation or those ERP exceptions.
An attention record never asserts that this user may confirm it.

Customer records navigate to existing order history; Sales records navigate to
the assigned-company order detail. Admin records use the #225 contract
/orders?companyId=UUID&orderId=UUID. Merge Admin Orders PR #228 before Dashboard.
All destination workflows recheck their own authority. Unauthenticated persona
previews retain the explicit Foundation screen without operational requests.

The metric/table/attention layout follows the supplied design with existing
tokens, native links/refresh and locally contained mobile tables. Financial
aggregates, trends, frequent purchases, contacts and delivery estimates are not
available and no design samples substitute for them. Provider/API/client/UI,
scope/expiry, static/build and browser outcomes are recorded in the review PR.
