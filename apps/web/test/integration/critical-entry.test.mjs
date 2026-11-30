import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { criticalEntryFixture } from "../../../api/test/helpers/critical-entry-fixture.mjs";
import { oldPassword } from "../../../api/test/helpers/auth-fixture.mjs";
for (const provider of ["json", "postgresql"]) {
  test(
    provider +
      ": production clients complete Customer, Sales and Admin journeys through the actual API entry process",
    {
      skip:
        provider === "postgresql" &&
        !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
    },
    async (t) => {
      const f = await criticalEntryFixture(t, provider),
        vite = await createServer({
          root: fileURLToPath(new URL("../../", import.meta.url)),
          server: { middlewareMode: true },
        });
      t.after(() => vite.close());
      const load = (p) => vite.ssrLoadModule("/src/features/" + p);
      const { SessionClient } = await load("authentication/session.ts"),
        { SalesClient } = await load("sales-workspace/api.ts"),
        { DraftClient } = await load("order-drafts/api.ts"),
        { CatalogClient, customerCatalogAdapter } =
          await load("catalog/api.ts"),
        { ConfirmationClient } = await load("customer-confirmations/api.ts"),
        { AdminClient } = await load("admin-operations/api.ts"),
        { HistoryClient, emptyFilters } = await load("order-history/api.ts"),
        { AuditClient, emptyAuditFilters } = await load("audit-viewer/api.ts"),
        { CancellationClient } = await load("cancellations/api.ts");
      const s = new AbortController().signal,
        sessions = [];
      async function login(index) {
        const session = new SessionClient((path, init) =>
          fetch(f.url + path, init),
        );
        const user = await session.login(
          f.data.users[index].email,
          oldPassword,
        );
        sessions.push(session);
        return { session, user };
      }
      async function data(session, path, method = "GET", body, status = 200) {
        const r = await session.request(path, {
          method,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: s,
        });
        assert.equal(r.status, status, "Unexpected HTTP status for " + path);
        assert.equal(r.headers.get("cache-control"), "no-store");
        return (await r.json()).data;
      }
      const ca = await login(2),
        cu = await login(3),
        sales = await login(1),
        admin = await login(0),
        foreign = await login(5);
      const catalog = new CatalogClient(
        customerCatalogAdapter((path, signal) =>
          ca.session.request(path, { method: "GET", signal }),
        ),
      );
      const products = await catalog.list(
        {
          offset: 0,
          limit: 20,
          search: "",
          category: "",
          brand: "",
          availability: "all",
        },
        s,
      );
      assert.ok(products.items.length);
      assert.equal(
        (await catalog.detail(products.items[0].id, s)).id,
        products.items[0].id,
      );
      const draftClient = new DraftClient(ca.session, ca.user),
        draft = await draftClient.create();
      let basket = await draftClient.read(draft.id);
      basket = await draftClient.add(
        basket,
        products.items[0].id,
        products.items[0].minimumOrderQuantity,
      );
      basket = await draftClient.update(basket, basket.items[0], "2");
      assert.equal((await draftClient.read(draft.id)).items[0].quantity, "2");
      const addresses = await data(ca.session, "/api/v1/delivery-addresses");
      const address = addresses.items[0];
      assert.ok(address);
      basket = await draftClient.address(basket, address.id);
      assert.equal(
        (
          await foreign.session.request("/api/v1/order-drafts/" + draft.id, {
            method: "GET",
            signal: s,
          })
        ).status,
        404,
      );
      await draftClient.remove(basket, basket.items[0]);
      basket = await draftClient.read(draft.id);
      assert.equal(basket.items.length, 0);
      await draftClient.delete(basket);
      const sc = new SalesClient(sales.session, sales.user);
      assert.ok(
        (await sc.companies(0, s)).items.some((c) => c.id === f.company),
      );
      let assisted = await sc.create(f.company, address.id, s);
      assisted = await sc.item(
        f.company,
        assisted.draft,
        { kind: "add", productId: products.items[0].id, quantity: "2" },
        s,
      );
      const note = await sc.addNote(
        f.company,
        assisted.draft.id,
        "Synthetic internal note",
        s,
      );
      assert.equal(
        (await sc.notes(f.company, assisted.draft.id, 0, s)).items[0].id,
        note.id,
      );
      const confirmation = await sc.requestConfirmation(
        f.company,
        assisted.draft,
        cu.user.id,
        s,
        "critical-entry-confirmation",
      );
      assert.equal(
        (
          await sc.requestConfirmation(
            f.company,
            assisted.draft,
            cu.user.id,
            s,
            "critical-entry-confirmation",
          )
        ).id,
        confirmation.id,
      );
      const decision = new ConfirmationClient(cu.session, cu.user);
      assert.equal(
        (await decision.find(assisted.draft.id, s)).confirmation.status,
        "PENDING",
      );
      await assert.rejects(
        new ConfirmationClient(foreign.session, foreign.user).find(
          assisted.draft.id,
          s,
        ),
      );
      const history = new HistoryClient(ca.session, ca.user);
      if (provider === "json") {
        await decision.decide(
          assisted.draft.id,
          confirmation.id,
          "REJECTED",
          "Synthetic customer decision",
          s,
        );
        assert.equal(
          (await sc.order(f.company, assisted.draft.id, s)).status,
          "REJECTED",
        );
        assert.ok(
          (await history.list(emptyFilters, 0, s)).items.some(
            (o) => o.id === assisted.draft.id,
          ),
        );
      } else {
        await decision.decide(
          assisted.draft.id,
          confirmation.id,
          "CONFIRMED",
          null,
          s,
        );
        const quote = await decision.quote(
          assisted.draft.id,
          confirmation.id,
          s,
        );
        await decision.submit(assisted.draft.id, quote, s);
        assert.equal(
          (await sc.order(f.company, assisted.draft.id, s)).status,
          "SUBMITTED",
        );
        const cancel = new CancellationClient(ca.session, ca.user),
          key = randomUUID();
        const result = await cancel.submit(
          assisted.draft.id,
          "Synthetic cancellation",
          key,
          s,
        );
        assert.equal(
          (
            await cancel.submit(
              assisted.draft.id,
              "Synthetic cancellation",
              key,
              s,
            )
          ).cancellation.id,
          result.cancellation.id,
        );
        assert.equal(
          (await history.find(assisted.draft.id, s)).order.status,
          "CANCELLED",
        );
        const rows = (
          await f.pool.query(
            "SELECT count(*)::integer AS n FROM integration_transactions WHERE operation='ORDER_SUBMISSION' AND order_id=$1",
            [assisted.draft.id],
          )
        ).rows;
        assert.equal(rows[0].n, 1);
      }
      const ac = new AdminClient(admin.session, admin.user);
      assert.ok(
        (await ac.companies(0, s)).items.some((c) => c.id === f.company),
      );
      assert.equal(
        await ac.changeCompany(f.company, "ACTIVE", "SUSPENDED", s),
        "SUSPENDED",
      );
      await assert.rejects(sc.company(f.company, s));
      await assert.rejects(
        catalog.list(
          {
            offset: 0,
            limit: 20,
            search: "",
            category: "",
            brand: "",
            availability: "all",
          },
          s,
        ),
      );
      assert.equal(
        await ac.changeCompany(f.company, "SUSPENDED", "ACTIVE", s),
        "ACTIVE",
      );
      const fresh = await login(2);
      assert.ok(fresh.user);
      const audit = new AuditClient(admin.session, admin.user);
      const events = await audit.list(
        {
          ...emptyAuditFilters,
          companyId: f.company,
          action: "company.suspended",
        },
        0,
        s,
      );
      assert.ok(events.items.length);
      for (const session of sessions) await session.logout().catch(() => {});
    },
  );
}
