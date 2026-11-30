# Critical end-to-end journeys

Issue: #101 / B2B-089. Run npm run test:critical from the repository root. The
full npm run check includes the same suite. Build output must be current.

These tests launch the actual built Portal API entry point in a separate process,
with real HTTP Mock ERP and production SessionClient/feature clients loaded by
Vite. They exercise runtime storage/service/router composition rather than
injecting a hand-built Portal application. They do not automate a browser.

## Reproducible coverage

Both JSON and PostgreSQL run the following journey:

1. Customer Admin/User, assigned Sales, Internal Admin and foreign-company users
   sign in through actual HTTP session issuance and current-account verification.
2. Customer reads company catalogue/detail, creates a draft, adds/changes/removes
   an item, chooses delivery, rereads persisted state and deletes the empty draft.
   A foreign-company Customer User cannot read that draft.
3. Assigned Sales reads its company, creates an assisted draft, adds an item and
   private note, and requests Customer User confirmation. Reusing the same command
   key returns the same confirmation. Foreign-company confirmation read is denied.
4. JSON Customer rejects the assisted draft, and Sales/history show the retained
   rejection. PostgreSQL Customer confirms, obtains a fresh submission quote,
   submits through actual Mock ERP HTTP, and sees the submitted order. Customer
   cancellation/replay retains one cancellation and history becomes CANCELLED;
   one initial submission transaction exists.
5. Internal Admin lists companies, suspends the company, observes loss of Sales
   company access and Customer catalogue access, reactivates it, and verifies a
   fresh Customer login plus the retained company.suspended audit event.
6. Sessions are ended; the child process stops before fixture/schema cleanup.

JSON preserves its existing unsupported submission boundary; the suite does not
claim a successful JSON ERP submission. Provider and failure-path suites cover
additional malformed input, concurrency, retry and interruption cases.

## Isolation and prerequisites

JSON uses an owned temporary directory. PostgreSQL requires the explicit
B2B_TEST_MIGRATIONS_DATABASE_URL test opt-in and a test role with CREATEDB. It
creates a uniquely named b2b_critical_ database, runs existing migrations in an
owned schema and sets that database's default search path. This lets the entry
process use a normal DATABASE_URL without weakening the runtime prohibition on
URL options. Cleanup closes the child and fixture connections before dropping
only its generated database. Never point these tests at production.

Only offline setup writes through fixture services. Once the child is running,
business mutations use HTTP; parent SQL reads inspect retained evidence. Child
logs and credential proofs are drained without reflection. The synthetic JWT key
exists only in the child environment. No repository runtime configuration,
dependency, auth policy or production environment is changed by this QA issue.

## Browser evidence and acceptance boundary

PR review records observed browser journeys against the combined batch heads,
along with exact revision and full regression results. Company Users and Profile
have separate implementation PRs and provider/API/client/browser evidence. This
test-only PR remains independently based on main; feature code is not duplicated
into its diff. Merge those feature PRs before treating frontend completion as met.

The issue remains Review pending owner approval/merge. Self-review is not
independent QA approval. #102 remains held until frontend completion, and no
deployment or production verification is implied.
