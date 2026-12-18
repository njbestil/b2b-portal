import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { businessFixture } from "./order-business-fixture.mjs";
import { createApp } from "../../dist/app.js";
import { createLogin } from "../../dist/services/login.js";
import { verifyPassword } from "../../dist/infrastructure/passwords.js";
import {
  createAdminDrafts,
  createSalesDrafts,
} from "../../dist/services/order-drafts.js";
import { createCompanyProfiles } from "../../dist/services/company-profiles.js";
import { createDeliveryAddresses } from "../../dist/services/delivery-addresses.js";
import { createOrderNotes } from "../../dist/services/order-notes.js";
import { createConfirmationRequests } from "../../dist/services/confirmation-requests.js";
import { createCustomerConfirmations } from "../../dist/services/customer-confirmations.js";
import { createJsonRepositories } from "../../dist/infrastructure/json/repositories.js";
import { createPostgresRepositories } from "../../dist/infrastructure/postgres-repositories.js";
import { createJsonSalesAssignments } from "../../dist/infrastructure/json/sales-assignments.js";
import { createPostgresSalesAssignments } from "../../dist/infrastructure/postgres-sales-assignments.js";
import { createJsonCompanyProfiles } from "../../dist/infrastructure/json/company-profiles.js";
import { createPostgresCompanyProfiles } from "../../dist/infrastructure/postgres-company-profiles.js";
import { createJsonDeliveryAddresses } from "../../dist/infrastructure/json/delivery-addresses.js";
import { createPostgresDeliveryAddresses } from "../../dist/infrastructure/postgres-delivery-addresses.js";
import { createJsonOrderNotes } from "../../dist/infrastructure/json/order-notes.js";
import { createPostgresOrderNotes } from "../../dist/infrastructure/postgres-order-notes.js";
import { createJsonConfirmationRequests } from "../../dist/infrastructure/json/confirmation-requests.js";
import { createPostgresConfirmationRequests } from "../../dist/infrastructure/postgres-confirmation-requests.js";
import { createJsonCustomerConfirmations } from "../../dist/infrastructure/json/customer-confirmations.js";
import { createPostgresCustomerConfirmations } from "../../dist/infrastructure/postgres-customer-confirmations.js";
export async function salesFixture(t, provider, configure = () => ({})) {
  const f = await businessFixture(t, provider),
    sql = provider === "postgresql",
    store = sql ? f.pool : f.security;
  f.company = f.data.companies[0].id;
  if (!sql)
    await f.security.run(() =>
      writeFile(
        join(f.directory, "customer_sales_assignments.json"),
        JSON.stringify([
          {
            id: randomUUID(),
            companyId: f.company,
            salesStaffUserId: f.data.users[1].id,
            assignedByUserId: f.data.users[0].id,
            isPrimary: true,
            active: true,
            createdAt: new Date(f.now() - 1000).toISOString(),
            endedAt: null,
          },
        ]),
      ),
    );
  if (sql) {
    await f.pool.query(
      "INSERT INTO customer_sales_assignments(id,company_id,sales_staff_user_id,assigned_by_user_id,is_primary,active,created_at) VALUES($1,$2,$3,$4,true,true,$5)",
      [
        randomUUID(),
        f.company,
        f.data.users[1].id,
        f.data.users[0].id,
        new Date(f.now() - 1000),
      ],
    );
    for (const p of f.data.products)
      await f.pool.query(
        "UPDATE products SET default_price=$1,currency=$2 WHERE id=$3",
        [
          p.defaultPrice?.amount ?? null,
          p.defaultPrice?.currency ?? null,
          p.id,
        ],
      );
    for (const p of f.data.customer_product_prices)
      await f.pool.query(
        "INSERT INTO customer_product_prices(id,company_id,product_id,amount,currency,valid_from,valid_to) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [
          randomUUID(),
          p.companyId,
          p.productId,
          p.price.amount,
          p.price.currency,
          p.price.validFrom,
          p.price.validTo,
        ],
      );
  }
  f.decisions = createCustomerConfirmations(
    sql
      ? createPostgresCustomerConfirmations(store, f.now)
      : createJsonCustomerConfirmations(store, f.now),
    f.record,
  );
  f.options = {
    sessions: f.auth,
    sessionLogin: f.auth.login,
    login: createLogin(f.authentication, verifyPassword, f.record),
    salesAssignments: sql
      ? createPostgresSalesAssignments(store, f.now)
      : createJsonSalesAssignments(store, f.now),
    companyRepositories: sql
      ? createPostgresRepositories(store)
      : createJsonRepositories(f.security.store),
    companyProfiles: createCompanyProfiles(
      sql
        ? createPostgresCompanyProfiles(store, f.now)
        : createJsonCompanyProfiles(store, f.now),
    ),
    deliveryAddresses: createDeliveryAddresses(
      sql
        ? createPostgresDeliveryAddresses(store, f.now)
        : createJsonDeliveryAddresses(store, f.now),
    ),
    adminDrafts: createAdminDrafts(f.repo, f.record),
    salesDrafts: createSalesDrafts(f.repo, f.record),
    orderNotes: createOrderNotes(
      sql
        ? createPostgresOrderNotes(store, f.now)
        : createJsonOrderNotes(store, f.now),
      f.record,
      randomUUID,
    ),
    confirmationRequests: createConfirmationRequests(
      sql
        ? createPostgresConfirmationRequests(store, f.now)
        : createJsonConfirmationRequests(store, f.now),
      f.record,
    ),
    customerConfirmations: f.decisions,
    logger() {},
  };
  Object.assign(f.options, await configure(f));
  const server = createApp(f.options).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  );
  f.url = `http://127.0.0.1:${server.address().port}`;
  f.reassign = async () => {
    if (sql)
      await f.pool.query(
        "UPDATE customer_sales_assignments SET active=false,ended_at=$1 WHERE company_id=$2",
        [new Date(f.now()), f.company],
      );
    else
      await f.security.run(() =>
        writeFile(join(f.directory, "customer_sales_assignments.json"), "[]"),
      );
  };
  return f;
}
