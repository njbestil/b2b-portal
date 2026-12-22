import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { salesFixture } from "../../../api/test/helpers/sales-ui-fixture.mjs";
import { oldPassword } from "../../../api/test/helpers/auth-fixture.mjs";
for (const provider of ["json", "postgresql"]) {
  const options = {
    skip:
      provider === "postgresql" && !process.env.B2B_TEST_MIGRATIONS_DATABASE_URL
        ? "Set B2B_TEST_MIGRATIONS_DATABASE_URL"
        : false,
  };
  async function fixture(t, admin = false) {
    const f = await salesFixture(t, provider),
      vite = await createServer({
        root: fileURLToPath(new URL("../../", import.meta.url)),
        server: { middlewareMode: true },
      });
    t.after(() => vite.close());
    const { SessionClient } = await vite.ssrLoadModule(
        "/src/features/authentication/session.ts",
      ),
      { SalesClient } = await vite.ssrLoadModule(
        "/src/features/sales-workspace/api.ts",
      );
    f.requests = [];
    f.session = new SessionClient((path, init) => {
      f.requests.push({
        path,
        method: init.method,
        key: init.headers?.["Idempotency-Key"],
      });
      return fetch(f.url + path, init);
    });
    const user = await f.session.login(
      f.data.users[admin ? 0 : 1].email,
      oldPassword,
    );
    f.client = new SalesClient(f.session, user, admin);
    f.signal = new AbortController().signal;
    return f;
  }
  test(
    provider +
      ": Admin can build and reopen a scoped draft with company pricing and stock",
    options,
    async (t) => {
      const f = await fixture(t, true),
        c = f.client,
        cid = f.company,
        s = f.signal;
      assert.equal((await c.company(cid, s)).id, cid);
      const catalog = await c.catalog(cid, 0, s),
        product = catalog.items[0],
        addresses = await c.addresses(cid, s);
      assert.ok(Object.hasOwn(product, "availableQuantity"));
      assert.deepEqual(await c.product(cid, product.id, s), product);
      const b = await c.create(cid, addresses[0].id, s, { source: "PHONE" });
      const edited = await c.item(
        cid,
        b.draft,
        {
          kind: "add",
          productId: product.id,
          quantity: product.minimumOrderQuantity,
        },
        s,
      );
      assert.deepEqual((await c.draftState(cid, b.draft.id, s)).basket, edited);
      await assert.rejects(c.basket(f.data.companies[1].id, b.draft.id, s));
      const contacts = await c.contacts(cid, 0, s);
      assert.ok(contacts.items.some((u) => u.id === f.cu.userId));
      await c.requestConfirmation(
        cid,
        edited.draft,
        f.cu.userId,
        s,
        "admin:" + edited.draft.id,
      );
      assert.ok(!f.requests.some((r) => r.path.startsWith("/api/v1/sales/")));
    },
  );

  test(
    `${provider}: real Sales client composes assigned customer, draft, notes, request and retained decision`,
    options,
    async (t) => {
      const f = await fixture(t),
        c = f.client,
        s = f.signal,
        cid = f.company;
      const list = await c.companies(0, s);
      assert.ok(list.items.some((x) => x.id === cid));
      assert.equal((await c.company(cid, s)).id, cid);
      const contacts = await c.contacts(cid, 0, s),
        catalog = await c.catalog(cid, 0, s),
        addresses = await c.addresses(cid, s);
      assert.ok(contacts.items.some((u) => u.id === f.cu.userId));
      assert.ok(catalog.items.length);
      assert.equal(
        (await c.product(cid, catalog.items[0].id, s)).sku,
        catalog.items[0].sku,
      );
      await assert.rejects(
        c.product(f.data.companies[1].id, catalog.items[0].id, s),
      );
      assert.ok(addresses.length);
      let basket = await c.create(cid, addresses[0].id, s, { source: "PHONE" });
      basket = await c.item(
        cid,
        basket.draft,
        {
          kind: "add",
          productId: catalog.items[0].id,
          quantity: catalog.items[0].minimumOrderQuantity,
        },
        s,
      );
      basket = await c.item(
        cid,
        basket.draft,
        { kind: "update", id: basket.items[0].id, quantity: "2" },
        s,
      );
      basket = await c.item(
        cid,
        basket.draft,
        { kind: "remove", id: basket.items[0].id },
        s,
      );
      assert.equal(basket.items.length, 0);
      basket = await c.item(
        cid,
        basket.draft,
        {
          kind: "add",
          productId: catalog.items[0].id,
          quantity: catalog.items[0].minimumOrderQuantity,
        },
        s,
      );
      basket.draft = await c.address(cid, basket.draft, addresses[0].id, s);
      assert.equal((await c.basket(cid, basket.draft.id, s)).items.length, 1);
      assert.equal((await c.notes(cid, basket.draft.id, 0, s)).total, 0);
      const note = await c.addNote(
        cid,
        basket.draft.id,
        "Synthetic private note\nSecond line",
        s,
      );
      assert.equal(
        (await c.notes(cid, basket.draft.id, 0, s)).items[0].id,
        note.id,
      );
      const confirmation = await c.requestConfirmation(
        cid,
        basket.draft,
        f.cu.userId,
        s,
        "sales-ui-key",
      );
      assert.equal(confirmation.status, "PENDING");
      assert.equal(
        (
          await c.requestConfirmation(
            cid,
            basket.draft,
            f.cu.userId,
            s,
            "sales-ui-key",
          )
        ).id,
        confirmation.id,
      );
      const recovered = await c.draftState(cid, basket.draft.id, s);
      assert.equal(recovered.basket, null);
      assert.equal(recovered.closed.status, "PENDING_CUSTOMER_CONFIRMATION");
      assert.ok(f.requests.some((r) => r.key === "sales-ui-key"));
      assert.equal(
        (await c.confirmation(cid, basket.draft.id, s)).id,
        confirmation.id,
      );
      assert.equal(
        (await c.orders(cid, 0, s)).items.find((o) => o.id === basket.draft.id)
          .status,
        "PENDING_CUSTOMER_CONFIRMATION",
      );
      assert.equal(
        (await c.order(cid, basket.draft.id, s)).integrationStatus,
        "NOT_SENT",
      );
      await assert.rejects(
        c.item(
          cid,
          basket.draft,
          { kind: "update", id: basket.items[0].id, quantity: "3" },
          s,
        ),
      );
      f.clock.value += 1000;
      await f.decisions.decide(
        f.cu,
        basket.draft.id,
        {
          confirmationId: confirmation.id,
          decision: "REJECTED",
          reason: "Synthetic customer reason",
        },
        randomUUID(),
      );
      assert.equal(
        (await c.confirmation(cid, basket.draft.id, s)).reason,
        "Synthetic customer reason",
      );
      const copy = await c.revise(cid, basket.draft.id, confirmation.id, s);
      assert.notEqual(copy, basket.draft.id);
      const revised = await c.basket(cid, copy, s);
      assert.equal(revised.items.length, basket.items.length);
      assert.equal(revised.draft.deliveryAddressId, null);
      assert.equal((await c.order(cid, basket.draft.id, s)).status, "REJECTED");
      const headers = {
        Authorization: `Bearer ${(await f.login(1)).accessToken}`,
      };
      const selected = `${f.url}/api/v1/sales/companies/${cid}/orders/${basket.draft.id}`;
      assert.equal(
        (await fetch(selected + "?unexpected=x", { headers })).status,
        400,
      );
      assert.equal((await fetch(selected)).status, 401);
      assert.equal(
        (
          await fetch(selected, {
            headers: {
              Authorization: `Bearer ${(await f.login(2)).accessToken}`,
            },
          })
        ).status,
        403,
      );
      assert.doesNotMatch(
        JSON.stringify(await c.order(cid, basket.draft.id, s)),
        /internal|note|reason|payload|snapshot/,
      );
      assert.equal(
        f.requests.some((r) => /\/submit/.test(r.path)),
        false,
      );
    },
  );
  test(
    `${provider}: Sales client preserves current assignment, company isolation and private-note boundaries`,
    options,
    async (t) => {
      const f = await fixture(t),
        c = f.client,
        s = f.signal,
        cid = f.company,
        other = f.data.companies[1].id;
      await assert.rejects(c.company(other, s));
      await assert.rejects(c.contacts(other, 0, s));
      await assert.rejects(c.orders(other, 0, s));
      const b = await c.create(cid, f.draft.deliveryAddressId, s, {
        source: "PHONE",
      });
      await c.addNote(cid, b.draft.id, "Synthetic private", s);
      const customer = await f.login(2),
        r = await fetch(
          `${f.url}/api/v1/companies/${cid}/orders/${b.draft.id}/internal-notes`,
          { headers: { Authorization: `Bearer ${customer.accessToken}` } },
        );
      assert.equal(r.status, 403);
      const page = await c.assignedOrders(0, s);
      const draftFilter = { search: "", status: "DRAFT", from: "", to: "" };
      const drafts = await c.assignedOrders(0, s, draftFilter, cid);
      assert.ok(drafts.counts.DRAFT > 0);
      assert.equal(drafts.total, drafts.counts.DRAFT);
      assert.ok(
        drafts.items.every((o) => o.companyId === cid && o.status === "DRAFT"),
      );
      const outside = await c.assignedOrders(0, s, draftFilter, other);
      assert.equal(outside.total, 0);
      assert.ok(Object.values(outside.counts).every((n) => n === 0));
      assert.ok(
        page.items.some((o) => o.id === b.draft.id && o.companyId === cid),
      );
      assert.ok(
        page.items.every(
          (o) =>
            o.companyId !== other &&
            !JSON.stringify(o).includes("Synthetic private"),
        ),
      );
      assert.ok(!(await c.assignedOrders(page.total, s)).items.length);
      await f.reassign();
      assert.ok(
        !(await c.assignedOrders(0, s)).items.some((o) => o.companyId === cid),
      );
      assert.equal((await c.companies(0, s)).items.length, 0);
      await assert.rejects(c.basket(cid, b.draft.id, s));
      await assert.rejects(c.notes(cid, b.draft.id, 0, s));
      await assert.rejects(c.order(cid, b.draft.id, s));
    },
  );
}
