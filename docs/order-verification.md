# Revised ordering verification (ORD-20)

Run from the repository root after installing workspace dependencies. The browser test uses Google Chrome and synthetic JSON fixtures. It starts loopback servers and creates a separate browser context per case. The fixtures expose order and authentication endpoints. Dashboard and configuration widgets are outside this test.

```powershell
npm run build
$env:ORDER_QA_TOOLS = Join-Path $env:TEMP ("order-tools-" + [guid]::NewGuid())
npm install --prefix $env:ORDER_QA_TOOLS --ignore-scripts --no-audit --no-fund playwright-core@1.66.1 esbuild@0.28.2 @guidepup/virtual-screen-reader@0.33.0
node --test apps/web/test/order-roles.browser.mjs
```

For Internal Admin, Sales Staff, Customer Admin and Customer User at 1366 × 844 and 390 × 844, the test signs in, activates Orders with Enter, checks the table and document width, then checks Tab and Shift+Tab from Create order. Guidepup reads the main region and checks the role-specific level-one heading and Create order announcement. These are desktop Chrome viewport checks with a virtual reader. Native assistive technology and touch behavior still need human assessment.

## Service and client regression checks

Set `B2B_TEST_MIGRATIONS_DATABASE_URL` to an isolated disposable PostgreSQL database. The tests can replace schema and data. Never use an existing QA or production database. Run serially and check the skipped count.

```powershell
node --test --test-concurrency=1 apps/api/test/*order*.test.mjs apps/api/test/*draft*.test.mjs apps/api/test/*cancel*.test.mjs apps/api/test/*confirm*.test.mjs apps/api/test/*submission*.test.mjs apps/api/test/tenant-isolation.test.mjs apps/api/test/fulfillment.test.mjs apps/api/test/erp-workflow.test.mjs apps/api/test/business-notifications.test.mjs apps/api/test/portal-configuration.test.mjs apps/mock-erp/test/*.test.mjs apps/web/test/*.test.mjs apps/web/test/integration/*-real-api.test.mjs
```

| Coverage                 | Evidence to inspect                                                                                                                                                                                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope and concurrency    | Tenant isolation, draft and item tests deny foreign access and check that competing edits cannot both win.                                                                                                                                           |
| Submission and recovery  | Assisted submission, ERP workflow and Mock ERP tests exercise direct checkout, customer decisions, replay, rejection and lost acknowledgements. Check dispatch counts and business status separately.                                                |
| Cancellation and reorder | Check concurrent decisions and terminal states. Reorder retains an eligible current address and clears an unavailable one. The original snapshot remains unchanged.                                                                                  |
| Attachments and PDF      | Sales draft tests inject scanner outcomes and verify access and immutable evidence. History UI tests parse generated confirmation PDFs and deny foreign, legacy and revoked reads. Live malware scanning requires separate environment verification. |

Record internal evidence against B2B-UAT-ORD-020 in the canonical workbook. The owner records human results separately.
