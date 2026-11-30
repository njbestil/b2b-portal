import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { authFixture } from "./auth-fixture.mjs";
import { createJsonAdminOrders } from "../../dist/infrastructure/json/admin-orders.js";
import { createPostgresAdminOrders } from "../../dist/infrastructure/postgres-admin-orders.js";
import { createJsonAdminCompanies } from "../../dist/infrastructure/json/admin-companies.js";
import { createPostgresAdminCompanies } from "../../dist/infrastructure/postgres-admin-companies.js";
import { createAdminOrders } from "../../dist/services/admin-orders.js";
import { createAuthorization } from "../../dist/services/authorization.js";
import { createOrderSnapshot } from "../../dist/services/order-snapshot.js";
import { createApp } from "../../dist/app.js";
export async function adminOrdersFixture(t, provider = "json") {
  const f = await authFixture(t, provider);
  for (let i = 0; i < 6; i++) await f.setUser({ mustChangePassword: false }, i);
  const company = f.data.companies[0].id,
    user = f.data.users[2],
    product = f.data.products[0],
    address = randomUUID();
  f.orders = Array.from({ length: 24 }, (_, i) => ({
    id: randomUUID(),
    companyId: company,
    createdByUserId: user.id,
    orderNumber: i ? `SYNTHETIC-${String(i).padStart(2, "0")}` : null,
    createdAt: `2026-11-${String(i + 1).padStart(2, "0")}T00:00:00.000Z`,
    status: i === 0 ? "DRAFT" : i === 1 ? "DELIVERED" : "SUBMITTED",
    integrationStatus: i === 0 ? "NOT_SENT" : i === 1 ? "SUCCESS" : "FAILED",
  }));
  f.snapshot = createOrderSnapshot({
    orderId: f.orders[1].id,
    companyId: company,
    submittedAt: "2026-11-02T00:05:00.000Z",
    submittedBy: {
      id: user.id,
      companyId: company,
      displayName: user.displayName,
      role: user.role,
    },
    delivery: {
      id: address,
      companyId: company,
      label: "Saved delivery",
      line1: "Synthetic line",
      contactName: null,
      contactPhone: null,
    },
    items: [
      {
        itemId: randomUUID(),
        productId: product.id,
        sku: product.sku,
        name: product.name,
        sellingUom: product.sellingUom,
        minimumOrderQuantity: "1",
        quantity: "2",
        unitPrice: "12.125",
        currency: "AED",
      },
    ],
  });
  f.orders[1] = {
    ...f.orders[1],
    submittedSnapshot: f.snapshot,
    deliveryAddressId: address,
    updatedAt: "2026-11-02T00:05:00.000Z",
    items: f.snapshot.items.map((i) => ({
      id: i.itemId,
      productId: i.productId,
      quantity: i.quantity,
    })),
  };
  f.orders[0] = {
    ...f.orders[0],
    deliveryAddressId: address,
    updatedAt: f.orders[0].createdAt,
    items: [{ id: randomUUID(), productId: product.id, quantity: "1.25" }],
  };
  f.foreign = {
    ...f.orders[2],
    id: randomUUID(),
    companyId: f.data.companies[1].id,
    createdByUserId: f.data.users[4].id,
    orderNumber: "FOREIGN",
  };
  f.addressId = address;
  if (provider === "json") {
    await f.security.store.replace("orders", [...f.orders, f.foreign]);
    await writeFile(
      join(f.directory, "delivery_addresses.json"),
      JSON.stringify([
        {
          id: address,
          companyId: company,
          label: "Saved delivery",
          address: { line1: "Synthetic line" },
        },
      ]),
    );
  } else {
    await f.pool.query(
      "INSERT INTO products(id,erp_product_reference,sku,name,selling_uom,minimum_order_quantity,active) VALUES($1,'SYNTHETIC',$2,$3,'CASE',1,true)",
      [product.id, product.sku, product.name],
    );
    await f.pool.query(
      "INSERT INTO delivery_addresses(id,company_id,label,address) VALUES($1,$2,'Saved delivery',$3::jsonb)",
      [address, company, JSON.stringify({ line1: "Synthetic line" })],
    );
    for (const r of [...f.orders, f.foreign]) {
      await f.pool.query(
        "INSERT INTO orders(id,company_id,created_by_user_id,order_number,created_at,order_status,integration_status,delivery_address_id,order_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)",
        [
          r.id,
          r.companyId,
          r.createdByUserId,
          r.orderNumber,
          r.createdAt,
          r.status,
          r.integrationStatus,
          r.deliveryAddressId ?? null,
          r.submittedSnapshot ? JSON.stringify(r.submittedSnapshot) : null,
        ],
      );
      for (const i of r.items ?? [])
        await f.pool.query(
          "INSERT INTO order_items(id,company_id,order_id,product_id,quantity) VALUES($1,$2,$3,$4,$5)",
          [i.id, r.companyId, r.id, i.productId, i.quantity],
        );
    }
  }
  f.adminOrders =
    provider === "json"
      ? createJsonAdminOrders(f.security, f.now)
      : createPostgresAdminOrders(f.pool, f.now);
  f.service = createAdminOrders(f.adminOrders);
  f.actor = async (i = 0) =>
    createAuthorization(f.auth.authenticateAccess).admit(
      (await f.login(i)).accessToken,
      "profile.read",
    );
  f.http = createApp({
    sessions: f.auth,
    sessionLogin: f.auth.login,
    login: async () => {
      throw new Error("Unused legacy login");
    },
    adminOrders: f.service,
    adminCompanies:
      provider === "json"
        ? createJsonAdminCompanies(f.security, f.now)
        : createPostgresAdminCompanies(f.pool, f.now),
    logger: () => {},
  }).listen(0, "127.0.0.1");
  await once(f.http, "listening");
  t.after(
    () =>
      new Promise((r) => {
        f.http.closeAllConnections();
        f.http.close(r);
      }),
  );
  f.url = "http://127.0.0.1:" + f.http.address().port;
  return f;
}
