import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer as createTcpServer } from "node:net";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { authFixture, oldPassword } from "./helpers/auth-fixture.mjs";
import { businessFixture } from "./helpers/order-business-fixture.mjs";
import { assistedFixture } from "./helpers/assisted-fixture.mjs";
import { cancellationFixture } from "./helpers/cancellation-fixture.mjs";
import { notificationDelivery } from "./helpers/notification-delivery-fixture.mjs";
import { createAuthorization } from "../dist/services/authorization.js";
import { createCustomerUsers } from "../dist/services/customer-users.js";
import { createJsonCustomerUsers } from "../dist/infrastructure/json/customer-users.js";
import { createPostgresCustomerUsers } from "../dist/infrastructure/postgres-customer-users.js";
import { createSalesDrafts } from "../dist/services/order-drafts.js";
import { createConfirmationRequests } from "../dist/services/confirmation-requests.js";
import { createCustomerConfirmations } from "../dist/services/customer-confirmations.js";
import { createJsonConfirmationRequests } from "../dist/infrastructure/json/confirmation-requests.js";
import { createPostgresConfirmationRequests } from "../dist/infrastructure/postgres-confirmation-requests.js";
import { createJsonCustomerConfirmations } from "../dist/infrastructure/json/customer-confirmations.js";
import { createPostgresCustomerConfirmations } from "../dist/infrastructure/postgres-customer-confirmations.js";
import {
  businessNotificationRecords as projectBusinessNotifications,
  notificationCursor,
} from "../dist/services/business-notifications.js";
import { notificationEventId } from "../dist/infrastructure/notification-event-id.js";
const businessNotificationRecords = (context, time) =>
  projectBusinessNotifications(context, time, notificationEventId);
import { createBusinessNotificationPump } from "../dist/infrastructure/business-notification-pump.js";
import { createJsonApplications } from "../dist/infrastructure/json/applications.js";
import { createPostgresApplications } from "../dist/infrastructure/postgres-applications.js";
import { createJsonApplicationReviews } from "../dist/infrastructure/json/application-reviews.js";
import { createPostgresApplicationReviews } from "../dist/infrastructure/postgres-application-reviews.js";
import { createApplicationDecisions } from "../dist/services/application-decisions.js";
import { createNotifications } from "../dist/services/notifications.js";
import { curatedApplicationNotification } from "../dist/services/business-notifications.js";
const actor = async (f, index) =>
  createAuthorization(f.auth.authenticateAccess).admit(
    (await f.login(index)).accessToken,
    "profile.read",
  );
async function base(t, provider) {
  const f = await authFixture(t, provider);
  for (let i = 0; i < 6; i++) await f.setUser({ mustChangePassword: false }, i);
  f.delivery = notificationDelivery(f, provider);
  return f;
}
const managed = (f) =>
  createCustomerUsers(
    f.provider === "json"
      ? createJsonCustomerUsers(f.security, f.now)
      : createPostgresCustomerUsers(f.pool, f.now),
    async () => f.passwordHash,
    f.record,
    randomUUID,
  );
const body = (n) => ({
  displayName: `Synthetic buyer ${n}`,
  email: `notice-${n}@example.test`,
  temporaryPassword: oldPassword,
});
for (const provider of ["json", "postgresql"]) {
  const options = {
    skip:
      provider === "postgresql" && !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL
        ? "Set B2B_TEST_MIGRATIONS_DATABASE_URL"
        : false,
  };
  test(
    `${provider}: actual application decisions recover missing approval/rejection notices and preserve legacy delivery`,
    options,
    async (t) => {
      const f = await base(t, provider),
        intake =
          provider === "json"
            ? createJsonApplications(
                f.directory,
                f.security.store,
                undefined,
                f.security,
              )
            : createPostgresApplications(f.pool),
        repo =
          provider === "json"
            ? createJsonApplicationReviews(f.security, f.now)
            : createPostgresApplicationReviews(f.pool, f.now),
        admin = await actor(f, 0);
      const decisions = createApplicationDecisions(repo, f.record, async () => {
        throw Error("PRIVATE_NOTIFICATION_FAILURE");
      });
      const applications = [];
      for (const decision of ["approve", "reject"]) {
        const input = {
          companyId: randomUUID(),
          administratorUserId: randomUUID(),
          deliveryAddressId: randomUUID(),
          companyName: "Synthetic company",
          tradeLicenseReference: randomUUID(),
          businessEmail: "synthetic@example.test",
          phone: "555",
          billingAddress: "Billing",
          deliveryAddress: "Delivery",
          administratorName: "Applicant",
          administratorEmail: randomUUID() + "@example.test",
          administratorMobile: "556",
          passwordHash: f.passwordHash,
          createdAt: new Date(f.now() - 1000).toISOString(),
        };
        await intake.submit(input);
        const pending = (await decisions.detail(admin, input.companyId))
          .application;
        await decisions.decide(
          admin,
          input.companyId,
          {
            version: pending.version,
            decision,
            ...(decision === "reject"
              ? { reason: "PRIVATE_REJECTION_REASON" }
              : {}),
          },
          randomUUID(),
        );
        applications.push({ input, decision });
      }
      await f.delivery.drain();
      await f.delivery.drain();
      let rows = await f.delivery.records();
      assert.equal(rows.length, 2);
      for (const { input, decision } of applications)
        assert.ok(
          rows.some(
            (r) =>
              r.userId === input.administratorUserId &&
              r.targetId === input.companyId &&
              r.type ===
                `application.${decision === "approve" ? "approved" : "rejected"}`,
          ),
        );
      assert.doesNotMatch(
        JSON.stringify(rows),
        /PRIVATE_|synthetic@example|passwordHash|scrypt/,
      );
      // Old random-ID application notices retain their identity, content and read state.
      const approval = rows.find((r) => r.type === "application.approved"),
        legacyId = randomUUID();
      if (provider === "json") {
        rows = rows.map((r) =>
          r.id === approval.id ? { ...r, id: legacyId } : r,
        );
        await writeFile(
          join(f.directory, "notifications.json"),
          JSON.stringify(rows),
        );
      } else
        await f.pool.query("UPDATE notifications SET id=$1 WHERE id=$2", [
          legacyId,
          approval.id,
        ]);
      await f.delivery.drain();
      rows = await f.delivery.records();
      assert.equal(rows.length, 2);
      assert.ok(rows.some((r) => r.id === legacyId));
      const input = curatedApplicationNotification({
        userId: approval.userId,
        type: approval.type,
        title: "Unused",
        message: "PRIVATE_REASON",
        targetType: "company",
        targetId: approval.targetId,
      });
      await createNotifications(
        {
          append: async (r) => {
            await f.delivery.sink.appendOnce(r);
            return r;
          },
        },
        () =>
          notificationEventId(
            `${input.type}:${input.targetId}:${input.userId}`,
          ),
      ).create(input);
      assert.equal((await f.delivery.records()).length, 2);
    },
  );
  test(
    `${provider}: actual Mock cancellation rejection creates one result without copying its reason`,
    options,
    async (t) => {
      const f = await cancellationFixture(t, provider, "rejected"),
        o = await f.order({
          status: "CONFIRMED",
          integration: "SUCCESS",
          linked: true,
        }),
        result = await f.cancel(
          f.customer,
          f.company,
          o.id,
          "notice-rejected",
          { reason: "PRIVATE_REASON" },
        );
      assert.equal(result.status, "REJECTED");
      const delivery = notificationDelivery(f, provider);
      await delivery.drain();
      await delivery.drain();
      const rows = await delivery.records();
      assert.equal(
        rows.filter((r) => r.type === "order.cancellation_rejected").length,
        1,
      );
      assert.doesNotMatch(
        JSON.stringify(rows),
        /PRIVATE_REASON|rejectionReason/,
      );
      assert.equal(f.calls, 1);
    },
  );
  test(
    `${provider}: actual user creation emits only intended recipients, survives concurrent sweeps/reopen and preserves read state`,
    options,
    async (t) => {
      const f = await base(t, provider),
        a = await actor(f, 2),
        created = (await managed(f).create(a, body(1), randomUUID())).user;
      await Promise.all([f.delivery.drain(), f.delivery.drain()]);
      let rows = await f.delivery.records();
      assert.deepEqual(
        rows.map((r) => r.userId).sort(),
        [a.userId, created.id].sort(),
      );
      assert.ok(
        rows.every(
          (r) => r.type === "user.created" && r.targetId === created.id,
        ),
      );
      assert.doesNotMatch(
        JSON.stringify(rows),
        /notice-1@|TemporarySynthetic|scrypt|passwordHash|requestId/,
      );
      const before = rows.map((r) => r.id).sort(),
        readAt = new Date(f.now() + 1000).toISOString();
      if (provider === "json") {
        rows[0].readAt = readAt;
        await writeFile(
          join(f.directory, "notifications.json"),
          JSON.stringify(rows),
        );
      } else
        await f.pool.query("UPDATE notifications SET read_at=$1 WHERE id=$2", [
          readAt,
          rows[0].id,
        ]);
      const reopen = notificationDelivery(f, provider);
      await reopen.drain();
      rows = await reopen.records();
      assert.deepEqual(rows.map((r) => r.id).sort(), before);
      assert.equal(rows.filter((r) => r.readAt !== null).length, 1);
    },
  );
  test(
    `${provider}: partial notification failure replays delivery without repeating a committed user creation`,
    options,
    async (t) => {
      const f = await base(t, provider),
        a = await actor(f, 2),
        created = (await managed(f).create(a, body(2), randomUUID())).user;
      let once = true;
      const faulty = {
        runPage: (cursor, work) =>
          f.delivery.source.runPage(cursor, (contexts, sink) =>
            work(contexts, {
              ...sink,
              appendOnce: async (r) => {
                const saved = await sink.appendOnce(r);
                if (once) {
                  once = false;
                  throw Error("PRIVATE_DELIVERY_FAILURE");
                }
                return saved;
              },
            }),
          ),
      };
      await assert.rejects(
        f.delivery.drain(f.delivery.make(faulty)),
        (e) => !e.message.includes("PRIVATE"),
      );
      await f.delivery.drain();
      assert.equal(
        (await f.delivery.records()).filter((r) => r.targetId === created.id)
          .length,
        2,
      );
      const users =
        provider === "json"
          ? await f.security.store.read("users")
          : (
              await f.pool.query("SELECT id FROM users WHERE id=$1", [
                created.id,
              ])
            ).rows;
      assert.equal(users.filter((u) => u.id === created.id).length, 1);
    },
  );
  test(
    `${provider}: source pages beyond fifty users deliver every record once`,
    options,
    async (t) => {
      const f = await base(t, provider),
        a = await actor(f, 2),
        service = managed(f);
      for (let n = 0; n < 51; n++)
        await service.create(a, body(100 + n), randomUUID());
      assert.ok((await f.delivery.drain()) > 5);
      assert.equal((await f.delivery.records()).length, 102);
      await f.delivery.drain();
      assert.equal((await f.delivery.records()).length, 102);
    },
  );
  test(
    `${provider}: actual assisted request and customer decision notify contact and current Sales once, never treat confirmation as ERP acknowledgement`,
    options,
    async (t) => {
      const f = await businessFixture(t, provider),
        cid = f.data.companies[0].id,
        sales = await f.actor(1),
        assignment = {
          id: randomUUID(),
          companyId: cid,
          salesStaffUserId: sales.userId,
          assignedByUserId: f.data.users[0].id,
          isPrimary: true,
          active: true,
          createdAt: new Date(f.now() - 1000).toISOString(),
          endedAt: null,
        };
      if (provider === "json")
        await writeFile(
          join(f.directory, "customer_sales_assignments.json"),
          JSON.stringify([assignment]),
        );
      else
        await f.pool.query(
          "INSERT INTO customer_sales_assignments(id,company_id,sales_staff_user_id,assigned_by_user_id,is_primary,active,created_at) VALUES($1,$2,$3,$4,true,true,$5)",
          [
            assignment.id,
            cid,
            sales.userId,
            assignment.assignedByUserId,
            assignment.createdAt,
          ],
        );
      const s = createSalesDrafts(f.repo, f.record)(cid);
      let draft = (
        await s.create(
          sales,
          { source: "PHONE", deliveryAddressId: f.draft.deliveryAddressId },
          randomUUID(),
        )
      ).draft;
      draft = (
        await s.changeItem(
          sales,
          draft.id,
          undefined,
          "add",
          {
            version: draft.version,
            productId: f.data.products[0].id,
            quantity: "1",
          },
          randomUUID(),
        )
      ).draft;
      const requests = createConfirmationRequests(
          provider === "json"
            ? createJsonConfirmationRequests(f.security, f.now)
            : createPostgresConfirmationRequests(f.pool, f.now),
          f.record,
        ),
        key = "notice-request",
        pending = await requests.request(
          sales,
          cid,
          draft.id,
          key,
          { version: draft.version, customerUserId: f.cu.userId },
          randomUUID(),
        );
      const delivery = notificationDelivery(f, provider);
      await delivery.drain();
      let rows = await delivery.records();
      assert.equal(rows.filter((r) => r.targetId === draft.id).length, 1);
      assert.equal(
        rows.find((r) => r.type === "order.confirmation_requested").userId,
        f.cu.userId,
      );
      f.clock.value += 1000;
      const decide = createCustomerConfirmations(
        provider === "json"
          ? createJsonCustomerConfirmations(f.security, f.now)
          : createPostgresCustomerConfirmations(f.pool, f.now),
        f.record,
      );
      await decide.decide(
        f.cu,
        draft.id,
        {
          confirmationId: pending.confirmation.id,
          decision: "CONFIRMED",
          reason: null,
        },
        randomUUID(),
      );
      if (provider === "json")
        await writeFile(
          join(f.directory, "customer_sales_assignments.json"),
          "[]",
        );
      else
        await f.pool.query(
          "UPDATE customer_sales_assignments SET active=false WHERE company_id=$1",
          [cid],
        );
      await delivery.drain();
      assert.equal(
        (await delivery.records()).filter(
          (r) => r.type === "order.customer_confirmed",
        ).length,
        0,
      );
      if (provider === "json")
        await writeFile(
          join(f.directory, "customer_sales_assignments.json"),
          JSON.stringify([assignment]),
        );
      else
        await f.pool.query(
          "UPDATE customer_sales_assignments SET active=true WHERE company_id=$1",
          [cid],
        );
      await delivery.drain();
      await delivery.drain();
      rows = await delivery.records();
      assert.equal(rows.filter((r) => r.targetId === draft.id).length, 2);
      assert.equal(
        rows.find((r) => r.type === "order.customer_confirmed").userId,
        sales.userId,
      );
      assert.equal(
        rows.some((r) => r.type === "order.confirmed"),
        false,
      );
      // A new retained decision after reassignment does not notify a former Sales owner.
      if (provider === "json")
        await writeFile(
          join(f.directory, "customer_sales_assignments.json"),
          "[]",
        );
      else
        await f.pool.query(
          "UPDATE customer_sales_assignments SET active=false WHERE company_id=$1",
          [cid],
        );
      const count = rows.length;
      await delivery.drain();
      assert.equal((await delivery.records()).length, count);
    },
  );
  test(
    `${provider}: actual local and Mock-linked cancellation outcomes are private, correlated and duplicate-free`,
    options,
    async (t) => {
      const f = await cancellationFixture(t, provider),
        delivery = notificationDelivery(f, provider),
        local = await f.order();
      const first = await f.cancel(
        f.customer,
        f.company,
        local.id,
        "notice-cancel-local",
        { reason: "PRIVATE_LOCAL_REASON" },
      );
      assert.equal(first.status, "APPROVED");
      await delivery.drain();
      const linked = await f.order({
        status: "CONFIRMED",
        integration: "SUCCESS",
        linked: true,
      });
      const result = await f.cancel(
        f.customer,
        f.company,
        linked.id,
        "notice-cancel-linked",
        { reason: "PRIVATE_LINK_REASON" },
      );
      assert.equal(result.status, "APPROVED");
      await delivery.drain();
      await delivery.drain();
      const rows = await delivery.records();
      assert.equal(
        rows.filter((r) => r.type === "order.cancellation_approved").length,
        2,
      );
      assert.ok(rows.every((r) => r.userId === f.customer.userId));
      assert.equal(f.calls, 1);
      assert.doesNotMatch(
        JSON.stringify(rows),
        /PRIVATE_|payload|customerReference|decision_reason/,
      );
    },
  );
}
test(
  "actual SQL/Mock assisted submission acknowledges the confirming customer and Sales without duplicate ERP sends",
  {
    skip: !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL
      ? "Set B2B_TEST_MIGRATIONS_DATABASE_URL"
      : false,
  },
  async (t) => {
    const f = await assistedFixture(t),
      delivery = notificationDelivery(f, "postgresql"),
      q = await f.quote();
    await f.send(q);
    await delivery.drain();
    await delivery.drain();
    const rows = (await delivery.records()).filter(
      (r) => r.type === "order.confirmed",
    );
    assert.deepEqual(
      rows.map((r) => r.userId).sort(),
      [f.approver.userId, f.sales.userId].sort(),
    );
    assert.equal(f.calls.length, 1);
    assert.equal((await f.state()).order_status, "SUBMITTED");
    assert.ok(
      rows.every((r) => r.message.includes("business and fulfillment status")),
    );
  },
);
test(
  "actual retained SQL customer rejection notifies Sales with curated content",
  {
    skip: !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL
      ? "Set B2B_TEST_MIGRATIONS_DATABASE_URL"
      : false,
  },
  async (t) => {
    const f = await assistedFixture(t, "REJECTED"),
      delivery = notificationDelivery(f, "postgresql");
    await delivery.drain();
    await delivery.drain();
    const rows = (await delivery.records()).filter(
      (r) => r.type === "order.customer_rejected",
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].userId, f.sales.userId);
    assert.doesNotMatch(
      rows[0].message,
      /Synthetic rejection|reason|ERP accepted/,
    );
  },
);
test("real API process automatically delivers retained JSON business notifications and deduplicates after restart", async (t) => {
  const f = await base(t, "json"),
    a = await actor(f, 2),
    created = (await managed(f).create(a, body(999), randomUUID())).user;
  async function launch() {
    const probe = createTcpServer();
    probe.listen(0, "127.0.0.1");
    await once(probe, "listening");
    const port = probe.address().port;
    await new Promise((r) => probe.close(r));
    const child = spawn(process.execPath, ["dist/index.js"], {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: {
        SystemRoot: process.env.SystemRoot,
        PATH: process.env.PATH,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        NODE_ENV: "test",
        API_HOST: "127.0.0.1",
        API_PORT: String(port),
        JSON_DATA_DIR: f.directory,
        DATABASE_URL: "",
        ERP_BASE_URL: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.resume();
    child.stderr.resume();
    let stopped = false;
    const stop = async () => {
      if (stopped) return;
      stopped = true;
      if (child.exitCode === null) {
        const exit = once(child, "exit");
        child.kill();
        await exit;
      }
    };
    t.after(stop);
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null)
        throw Error("Test API exited before notification delivery.");
      if (
        (await f.delivery.records()).filter((r) => r.targetId === created.id)
          .length === 2
      )
        return stop;
      await delay(50);
    }
    throw Error("Test API did not deliver its retained notifications.");
  }
  const stop = await launch();
  await stop();
  const ids = (await f.delivery.records()).map((r) => r.id).sort();
  const second = await launch();
  await delay(800);
  await second();
  assert.deepEqual((await f.delivery.records()).map((r) => r.id).sort(), ids);
});
test(
  "actual SQL uncertain submission creates one meaningful delay notice without retrying business work",
  {
    skip: !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL
      ? "Set B2B_TEST_MIGRATIONS_DATABASE_URL"
      : false,
  },
  async (t) => {
    const f = await assistedFixture(t),
      q = await f.quote(),
      send = f.make(f.source, {
        async send() {
          throw Error("PRIVATE_TIMEOUT");
        },
      });
    await send(f.approver, f.id, "notice-timeout", {
      confirmationId: f.confirmationId,
      quoteToken: q.token,
    });
    const delivery = notificationDelivery(f, "postgresql");
    await delivery.drain();
    await delivery.drain();
    const rows = (await delivery.records()).filter(
      (r) => r.type === "order.processing_delayed",
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].userId, f.approver.userId);
    assert.doesNotMatch(rows[0].message, /PRIVATE_TIMEOUT|OUTCOME_UNKNOWN/);
    assert.equal(f.calls.length, 0);
    assert.equal((await f.state()).integration_status, "FAILED");
  },
);
test("processing-delay threshold, recipient scope and Sales reassignment are enforced by curated event projection", () => {
  const cid = randomUUID(),
    uid = randomUUID(),
    oid = randomUUID(),
    now = Date.now(),
    at = new Date(now - 60000).toISOString(),
    snapshot = {
      companyId: cid,
      orderId: oid,
      submittedAt: at,
      submittedBy: { id: uid },
    },
    record = {
      kind: "order",
      id: oid,
      companyId: cid,
      creatorId: uid,
      status: "SUBMITTED",
      integrationStatus: "PENDING",
      at,
      erpReference: null,
      snapshot,
    },
    context = {
      record,
      company: { id: cid, status: "ACTIVE" },
      users: [
        { id: uid, companyId: cid, role: "CUSTOMER_USER", status: "ACTIVE" },
      ],
      primarySalesId: null,
    };
  assert.deepEqual(
    businessNotificationRecords(context, now - 1).map((r) => r.type),
    ["order.submitted"],
  );
  assert.deepEqual(
    businessNotificationRecords(context, now).map((r) => r.type),
    ["order.submitted", "order.processing_delayed"],
  );
  const seller = randomUUID();
  context.users.push({
    id: seller,
    role: "SALES_STAFF",
    companyId: null,
    status: "ACTIVE",
  });
  context.primarySalesId = seller;
  record.creatorId = seller;
  for (const status of ["FULFILLING", "DELIVERED"]) {
    record.status = status;
    const events = businessNotificationRecords(context, now);
    assert.deepEqual(
      events.map((e) => e.id),
      businessNotificationRecords(context, now + 1).map((e) => e.id),
    );
    assert.deepEqual(
      events
        .filter((e) => e.type === "order." + status.toLowerCase())
        .map((e) => e.userId),
      [uid, seller],
    );
    assert.ok(events.every((e) => e.targetId === oid));
  }
  context.primarySalesId = null;
  assert.ok(
    businessNotificationRecords(context, now).every((e) => e.userId === uid),
  );
  assert.equal(
    businessNotificationRecords(
      { ...context, users: [{ ...context.users[0], companyId: randomUUID() }] },
      now,
    ).length,
    0,
  );
  assert.equal(
    businessNotificationRecords(
      { ...context, company: { id: cid, status: "SUSPENDED" } },
      now,
    ).length,
    0,
  );
  assert.equal(notificationEventId("x"), notificationEventId("x"));
  assert.notEqual(notificationEventId("x"), notificationEventId("y"));
  for (const c of [
    { kind: 5, after: null },
    { kind: 0, after: "../" },
  ])
    assert.throws(() => notificationCursor(c));
});
test("notification pump has one in-flight page, stops/drains, and logs only safe failure classification", async () => {
  let release,
    started = 0;
  const wait = new Promise((r) => {
      release = r;
    }),
    logs = [],
    pump = createBusinessNotificationPump(
      {
        async page() {
          started++;
          await wait;
          throw Error("PRIVATE_PUMP_FAILURE");
        },
      },
      (_, e) => logs.push(e),
      { intervalMs: 5, pagePauseMs: 1 },
    );
  pump.start();
  pump.start();
  assert.equal(started, 1);
  const stop = pump.stop();
  release();
  await stop;
  assert.equal(started, 1);
  assert.equal(logs.length, 1);
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE/);
});
