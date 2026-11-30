# Sales confirmation and cancellation verification

B2B-087 / #99 verifies composed permissions and state transitions using real
authenticated HTTP routers, SQL/JSON adapters, isolated persistence and
the local Mock ERP. It adds no production behavior or packages.

`apps/api/test/sales-cancellation-workflows.test.mjs` composes the existing Sales
fixture with cancellation/status and PostgreSQL normal submission capabilities.
The optional fixture configuration hook runs before the single Portal listener
starts; existing Sales UI tests retain their default composition.

| Journey                                                                                  | Assertions                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sales draft → request → designated customer confirmation → assigned Sales cancellation   | Same confirmation identity on request replay; other roles/tenants and anonymous decisions denied; creator draft frozen; private notes absent from customer responses; customer confirmation is still `PENDING_CUSTOMER_CONFIRMATION` / `NOT_SENT`; direct cancellation is terminal and uses no ERP call; exact cancellation replay retains one request/outcome. |
| Customer Admin rejection → Sales recorded decision → opposing decision/cancellation      | Normal same-company Customer Admin may reject; trimmed reason and immutable decision survive exact replay; opposing contact decision conflicts; rejected order cannot be cancelled or sent; Sales can read the saved decision.                                                                                                                                  |
| Assignment removed after request → former Sales denied → customer review/cancel          | Existing Sales token loses draft/confirmation/cancellation access; customer can still review and decide the retained request and cancel before submission; no former Sales authority or ERP side effects are restored.                                                                                                                                          |
| PostgreSQL confirmed customer → normal submission → actual Mock ERP → Sales cancellation | Sales cannot quote/submit; another customer cannot impersonate the recorded approver; fresh quote and normal submission endpoint produce one send despite replay; Sales creator and actual customer snapshot are preserved; actual linked cancellation sends once, remains terminal on replay and leaves the financial snapshot unchanged.                      |

The first three journeys run against both JSON and PostgreSQL. JSON normal ERP
submission remains explicitly unavailable; the SQL/Mock journey exercises the
supported production-shaped submission transaction without inventing JSON parity.
Negative assertions accept only the established 403/404 authorization/non-disclosure
outcomes, never server failures. Confirmation commands use the existing 202 contract.

Audit assertions distinguish accepted commands from canonical business records:
each accepted confirmation command, including an exact replay, emits its own audit
event, while the confirmation identity/time/decision remain unchanged. Cancellation
events target `cancellation_request` and correlate to the order through
`metadata.orderId`; direct completion and remote decision use their existing distinct
event names. Successful cancellation replays do not create additional outcomes.

Existing focused suites supply complementary boundaries: `confirmation-requests`,
`customer-confirmations`, `assisted-submission`, `cancellation`, `json-cancellation`
and `cancellation-status` cover races, expiry/revocation, stale terms, delivered orders,
uncertain in-flight/ERP outcomes, storage failure and restart recovery. Existing web
Sales/cancellation real-API tests cover the production client contracts. These checks
use actual providers rather than mocks of the business state machine.

Build API and Mock ERP, set all three `B2B_TEST_*DATABASE_URL` opt-ins to disposable
PostgreSQL, and run the new test plus these existing suites with Node's repository
test runner. Run root formatting, lint and type checks and the combined batch check.
Record observed results in the PR; do not infer CI, browser, deployment or independent
QA approval from these tests. Every fixture stops its listeners and removes its own
JSON directory or SQL schema.
