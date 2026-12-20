import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { salesFixture } from "./helpers/sales-ui-fixture.mjs";
import {
  createJsonCancellation,
  createJsonCancellationStatus,
} from "../dist/infrastructure/json/cancellation.js";
import { createPostgresCancellation } from "../dist/infrastructure/postgres-cancellation.js";
import { createPostgresCancellationStatus } from "../dist/infrastructure/postgres-cancellation-status.js";
import { createJsonCompanyProfiles } from "../dist/infrastructure/json/company-profiles.js";
import { createPostgresCompanyProfiles } from "../dist/infrastructure/postgres-company-profiles.js";
import { createCancellationStatus } from "../dist/services/cancellation-status.js";
import { createMockCancellationAdapter } from "../dist/infrastructure/mock-cancellation-adapter.js";
import { createMockSubmissionAdapter } from "../dist/infrastructure/mock-submission-adapter.js";
import { createPostgresOrderSubmission } from "../dist/infrastructure/postgres-order-submission.js";

async function fixture(t, provider) {
  const f = await salesFixture(t, provider, async (f) => {
    const sql = provider === "postgresql",
      config = {
        baseUrl: `http://127.0.0.1:${f.server.address().port}/mock-erp/v1/`,
        timeoutMs: 5000,
      },
      cancel = createMockCancellationAdapter(config),
      submit = createMockSubmissionAdapter(config);
    f.cancelCalls = [];
    f.submitCalls = [];
    const gateway = {
      async cancel(input) {
        f.cancelCalls.push(input);
        return cancel.cancel(input);
      },
    };
    return {
      orderDrafts: f.service,
      orderCancellation: sql
        ? createPostgresCancellation(f.pool, gateway)
        : createJsonCancellation(f.security, gateway, f.now),
      cancellationStatus: createCancellationStatus(
        sql
          ? createPostgresCancellationStatus(f.pool)
          : createJsonCancellationStatus(f.security),
        sql
          ? createPostgresCompanyProfiles(f.pool, f.now)
          : createJsonCompanyProfiles(f.security, f.now),
      ),
      ...(sql
        ? {
            orderSubmission: createPostgresOrderSubmission(
              f.pool,
              f.source,
              { amount: "27.5", currency: "AED" },
              {
                async send(input) {
                  f.submitCalls.push(input);
                  return submit.send(input);
                },
              },
            ),
          }
        : {}),
    };
  });
  const tokens = new Map();
  f.http = async (index, method, path, body, key) => {
    if (index !== null && !tokens.has(index))
      tokens.set(index, (await f.login(index)).accessToken);
    const response = await fetch(f.url + path, {
      method,
      headers: {
        ...(index === null
          ? {}
          : { Authorization: `Bearer ${tokens.get(index)}` }),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const envelope = await response.json();
    return { status: response.status, ...envelope };
  };
  f.state = async (id) =>
    provider === "json"
      ? (await f.security.store.read("orders")).find((o) => o.id === id)
      : (
          await f.pool.query(
            'SELECT order_status AS status,integration_status AS "integrationStatus",created_by_user_id AS "createdByUserId",order_snapshot AS snapshot FROM orders WHERE id=$1',
            [id],
          )
        ).rows[0];
  f.audits = async (id) =>
    provider === "json"
      ? JSON.parse(
          await readFile(join(f.directory, "audit_logs.json"), "utf8"),
        ).filter((a) => a.targetId === id || a.metadata.orderId === id)
      : (
          await f.pool.query(
            "SELECT action,actor_user_id AS \"actorUserId\" FROM audit_logs WHERE target_id=$1 OR metadata->>'orderId'=$1::text",
            [id],
          )
        ).rows;
  f.prepare = async () => {
    const path = `/api/v1/sales/companies/${f.company}/order-drafts`;
    let r = await f.http(1, "POST", path, {
      source: "PHONE",
      deliveryAddressId: f.draft.deliveryAddressId,
    });
    assert.equal(r.status, 201);
    let draft = r.data.draft;
    r = await f.http(1, "POST", `${path}/${draft.id}/items`, {
      version: draft.version,
      productId: f.data.products[0].id,
      quantity: "1",
    });
    assert.equal(r.status, 200);
    draft = r.data.draft;
    const notes = `/api/v1/companies/${f.company}/orders/${draft.id}/internal-notes`;
    assert.equal(
      (await f.http(1, "POST", notes, { note: "PRIVATE_SALES_WORKFLOW_NOTE" }))
        .status,
      201,
    );
    const requestPath = `/api/v1/sales/companies/${f.company}/orders/${draft.id}/confirmation`,
      body = { version: draft.version, customerUserId: f.cu.userId },
      key = randomUUID();
    r = await f.http(1, "POST", requestPath, body, key);
    assert.equal(r.status, 202);
    const confirmation = r.data.confirmation;
    const replay = await f.http(1, "POST", requestPath, body, key);
    assert.equal(replay.status, 202);
    assert.equal(replay.data.confirmation.id, confirmation.id);
    return {
      id: draft.id,
      draft,
      confirmation,
      requestPath,
      draftPath: `${path}/${draft.id}`,
      decisionPath: `/api/v1/orders/${draft.id}/confirmation`,
      cancelPath: `/api/v1/companies/${f.company}/orders/${draft.id}/cancellations`,
      notes,
    };
  };
  f.decide = (p, index = 3, decision = "CONFIRMED", reason = null) =>
    f.http(index, "POST", p.decisionPath, {
      confirmationId: p.confirmation.id,
      decision,
      reason,
    });
  return f;
}
for (const provider of ["json", "postgresql"]) {
  const options = {
    skip:
      provider === "postgresql" && !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL
        ? "Set B2B_TEST_MIGRATIONS_DATABASE_URL"
        : false,
  };
  test(
    `${provider}: Sales request -> designated customer confirmation -> assigned Sales direct cancellation is frozen, private and replay-safe`,
    options,
    async (t) => {
      const f = await fixture(t, provider),
        p = await f.prepare();
      assert.equal(
        (await f.state(p.id)).status,
        "PENDING_CUSTOMER_CONFIRMATION",
      );
      for (const index of [0, 1, 4, 5])
        assert.ok([403, 404].includes((await f.decide(p, index)).status));
      assert.equal(
        (
          await f.http(null, "POST", p.decisionPath, {
            confirmationId: p.confirmation.id,
            decision: "CONFIRMED",
            reason: null,
          })
        ).status,
        401,
      );
      const confirmed = await f.decide(p);
      assert.equal(confirmed.status, 202);
      assert.equal(confirmed.data.confirmation.status, "CONFIRMED");
      assert.equal(confirmed.data.canSubmit, true);
      assert.equal(
        (await f.state(p.id)).status,
        "PENDING_CUSTOMER_CONFIRMATION",
      );
      assert.equal((await f.state(p.id)).integrationStatus, "NOT_SENT");
      assert.doesNotMatch(
        JSON.stringify(confirmed),
        /PRIVATE_SALES_WORKFLOW_NOTE|passwordHash|refreshToken/,
      );
      const repeated = await f.decide(p);
      assert.equal(repeated.status, 202);
      assert.deepEqual(repeated.data.confirmation, confirmed.data.confirmation);
      assert.equal(
        (await f.decide(p, 3, "REJECTED", "Changed mind")).status,
        409,
      );
      assert.equal(
        (
          await f.http(1, "PATCH", p.draftPath, {
            version: p.draft.version,
            deliveryAddressId: null,
          })
        ).status,
        409,
      );
      assert.equal((await f.http(3, "GET", p.notes)).status, 403);
      assert.equal(
        (
          await f.http(
            0,
            "POST",
            p.cancelPath,
            { reason: "Admin is not a cancellation actor" },
            randomUUID(),
          )
        ).status,
        403,
      );
      assert.equal(
        (
          await f.http(
            4,
            "POST",
            p.cancelPath,
            { reason: "Foreign customer must not act" },
            randomUUID(),
          )
        ).status,
        404,
      );
      const key = randomUUID(),
        cancel = await f.http(
          1,
          "POST",
          p.cancelPath,
          { reason: "No longer required" },
          key,
        );
      assert.equal(cancel.status, 202);
      assert.equal(cancel.data.status, "APPROVED");
      const replay = await f.http(
        1,
        "POST",
        p.cancelPath,
        { reason: "No longer required" },
        key,
      );
      assert.equal(replay.status, 202);
      assert.equal(replay.data.requestId, cancel.data.requestId);
      assert.equal(
        (
          await f.http(
            1,
            "POST",
            p.cancelPath,
            { reason: "Changed reason" },
            key,
          )
        ).status,
        409,
      );
      assert.equal((await f.state(p.id)).status, "CANCELLED");
      assert.equal((await f.state(p.id)).integrationStatus, "NOT_SENT");
      assert.equal(f.cancelCalls.length, 0);
      assert.equal(f.submitCalls.length, 0);
      const visible = await f.http(3, "GET", p.cancelPath);
      assert.equal(visible.status, 200);
      assert.equal(visible.data.cancellation.status, "APPROVED");
      assert.doesNotMatch(
        JSON.stringify(visible),
        /PRIVATE_SALES_WORKFLOW_NOTE|No longer required/,
      );
      const events = await f.audits(p.id);
      assert.equal(
        events.filter((a) => a.action === "order.customer_confirmed").length,
        2,
      );
      assert.equal(
        events.filter((a) => a.action === "order.cancellation_completed")
          .length,
        1,
      );
    },
  );
  test(
    `${provider}: Customer Admin rejection remains terminal across Sales history, opposing replay and cancellation attempts`,
    options,
    async (t) => {
      const f = await fixture(t, provider),
        p = await f.prepare(),
        rejected = await f.decide(p, 2, "REJECTED", "  Duplicate request  ");
      assert.equal(rejected.status, 202);
      assert.equal(rejected.data.confirmation.reason, "Duplicate request");
      assert.equal(rejected.data.canSubmit, false);
      const repeated = await f.decide(p, 2, "REJECTED", "Duplicate request");
      assert.equal(repeated.status, 202);
      assert.deepEqual(repeated.data.confirmation, rejected.data.confirmation);
      assert.equal((await f.decide(p, 3, "CONFIRMED")).status, 409);
      const sales = await f.http(1, "GET", p.requestPath);
      assert.equal(sales.status, 200);
      assert.equal(sales.data.confirmation.status, "REJECTED");
      assert.equal(sales.data.confirmation.reason, "Duplicate request");
      assert.equal(
        (
          await f.http(
            1,
            "POST",
            p.cancelPath,
            { reason: "Cannot cancel rejected order" },
            randomUUID(),
          )
        ).status,
        409,
      );
      assert.equal((await f.state(p.id)).status, "REJECTED");
      assert.equal(f.cancelCalls.length, 0);
      assert.equal(f.submitCalls.length, 0);
      assert.equal(
        (await f.audits(p.id)).filter(
          (a) => a.action === "order.customer_rejected",
        ).length,
        2,
      );
    },
  );
  test(
    `${provider}: losing assignment removes Sales confirmation/cancellation access while the current customer retains the saved review`,
    options,
    async (t) => {
      const f = await fixture(t, provider),
        p = await f.prepare();
      await f.reassign();
      for (const [method, path, body] of [
        ["GET", p.requestPath],
        ["GET", p.draftPath],
        ["POST", p.cancelPath, { reason: "Former Sales must not act" }],
      ])
        assert.ok(
          [403, 404].includes(
            (await f.http(1, method, path, body, randomUUID())).status,
          ),
        );
      assert.equal(
        (await f.state(p.id)).status,
        "PENDING_CUSTOMER_CONFIRMATION",
      );
      assert.equal((await f.http(3, "GET", p.decisionPath)).status, 200);
      assert.equal((await f.decide(p)).status, 202);
      assert.equal(
        (await f.state(p.id)).status,
        "PENDING_CUSTOMER_CONFIRMATION",
      );
      const cancelled = await f.http(
        3,
        "POST",
        p.cancelPath,
        { reason: "Customer cancels before submission" },
        randomUUID(),
      );
      assert.equal(cancelled.status, 202);
      assert.equal(cancelled.data.status, "APPROVED");
      assert.equal((await f.state(p.id)).status, "CANCELLED");
      assert.equal(f.cancelCalls.length, 0);
      assert.equal(f.submitCalls.length, 0);
    },
  );
}
test(
  "PostgreSQL: confirmed customer uses normal ERP submission once, then assigned Sales cancels the actual Mock order once",
  {
    skip:
      !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL && "PostgreSQL required",
  },
  async (t) => {
    const f = await fixture(t, "postgresql"),
      p = await f.prepare();
    assert.equal((await f.decide(p)).status, 202);
    const quotePath = `/api/v1/orders/${p.id}/submission-quote`,
      quoteBody = { confirmationId: p.confirmation.id };
    assert.equal((await f.http(1, "POST", quotePath, quoteBody)).status, 403);
    const quote = await f.http(3, "POST", quotePath, quoteBody);
    assert.equal(quote.status, 200);
    const submitPath = `/api/v1/order-drafts/${p.id}/submit`,
      body = {
        confirmationId: p.confirmation.id,
        quoteToken: quote.data.token,
      },
      key = randomUUID();
    assert.equal(
      (await f.http(1, "POST", submitPath, body, randomUUID())).status,
      403,
    );
    assert.equal(
      (await f.http(2, "POST", submitPath, body, randomUUID())).status,
      409,
    );
    const submitted = await f.http(3, "POST", submitPath, body, key);
    assert.equal(submitted.status, 202);
    assert.equal((await f.http(3, "POST", submitPath, body, key)).status, 202);
    assert.equal(f.submitCalls.length, 1);
    const before = await f.state(p.id);
    assert.equal(before.status, "SUBMITTED");
    assert.equal(before.integrationStatus, "SUCCESS");
    assert.equal(before.createdByUserId, f.data.users[1].id);
    assert.equal(before.snapshot.submittedBy.id, f.cu.userId);
    const cancellationKey = randomUUID(),
      cancelled = await f.http(
        1,
        "POST",
        p.cancelPath,
        { reason: "Actual assisted order cancellation" },
        cancellationKey,
      );
    assert.equal(cancelled.status, 202);
    assert.equal(cancelled.data.status, "APPROVED");
    assert.equal(f.cancelCalls.length, 1);
    assert.equal(
      (
        await f.http(
          1,
          "POST",
          p.cancelPath,
          { reason: "Actual assisted order cancellation" },
          cancellationKey,
        )
      ).status,
      202,
    );
    assert.equal(f.cancelCalls.length, 1);
    assert.equal(f.submitCalls.length, 1);
    assert.equal((await f.state(p.id)).status, "CANCELLED");
    assert.deepEqual((await f.state(p.id)).snapshot, before.snapshot);
    assert.equal(
      (await f.http(3, "GET", p.cancelPath)).data.cancellation.status,
      "APPROVED",
    );
    const events = await f.audits(p.id);
    assert.equal(
      events.filter((a) => a.action === "order.submitted").length,
      1,
    );
    assert.equal(
      events.filter((a) => a.action === "order.cancellation_decided").length,
      1,
    );
  },
);
