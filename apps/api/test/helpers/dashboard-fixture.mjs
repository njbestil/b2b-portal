import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { authFixture } from "./auth-fixture.mjs";
import { createJsonDashboard } from "../../dist/infrastructure/json/dashboard.js";
import { createPostgresDashboard } from "../../dist/infrastructure/postgres-dashboard.js";
import { createDashboard } from "../../dist/services/dashboard.js";
import { createAuthorization } from "../../dist/services/authorization.js";
import { createApp } from "../../dist/app.js";
export async function dashboardFixture(t, provider = "json") {
  const f = await authFixture(t, provider);
  for (let i = 0; i < 6; i++) await f.setUser({ mustChangePassword: false }, i);
  const company = f.data.companies[0].id,
    foreign = f.data.companies[1].id;
  const statuses = [
    "DRAFT",
    "PENDING_CUSTOMER_CONFIRMATION",
    "SUBMITTED",
    "CONFIRMED",
    "FULFILLING",
    "DELIVERED",
    "CANCELLED",
    "REJECTED",
  ];
  f.orders = Array.from({ length: 30 }, (_, i) => ({
    id: randomUUID(),
    companyId: company,
    createdByUserId: f.data.users[2].id,
    orderNumber: i ? "SYNTHETIC-" + String(i).padStart(2, "0") : null,
    createdAt: new Date(Date.UTC(2026, 10, i + 1)).toISOString(),
    status: statuses[i % 8],
    integrationStatus:
      i % 8 < 2 ? "NOT_SENT" : i % 8 === 5 ? "SUCCESS" : "FAILED",
  }));
  f.foreignOrders = [0, 1].map((i) => ({
    id: randomUUID(),
    companyId: foreign,
    createdByUserId: f.data.users[4].id,
    orderNumber: "FOREIGN-" + i,
    createdAt: `2026-12-0${i + 1}T00:00:00.000Z`,
    status: i ? "DELIVERED" : "SUBMITTED",
    integrationStatus: i ? "SUCCESS" : "FAILED",
  }));
  f.assignment = {
    id: randomUUID(),
    companyId: company,
    salesStaffUserId: f.data.users[1].id,
    assignedByUserId: f.data.users[0].id,
    isPrimary: true,
    active: true,
    createdAt: "2026-10-01T00:00:00.000Z",
    endedAt: null,
  };
  const pending = {
    id: randomUUID(),
    legalName: "Synthetic pending record",
    tradeName: "Synthetic pending",
    status: "PENDING",
    erpCustomerReference: null,
  };
  if (provider === "json") {
    await f.security.store.replace("orders", [...f.orders, ...f.foreignOrders]);
    await f.security.store.replace("companies", [...f.data.companies, pending]);
    await writeFile(
      join(f.directory, "customer_sales_assignments.json"),
      JSON.stringify([f.assignment]),
    );
  } else {
    await f.pool.query(
      "INSERT INTO companies(id,legal_name,trade_name,status) VALUES($1,$2,$3,'PENDING')",
      [pending.id, pending.legalName, pending.tradeName],
    );
    for (const r of [...f.orders, ...f.foreignOrders])
      await f.pool.query(
        "INSERT INTO orders(id,company_id,created_by_user_id,order_number,created_at,order_status,integration_status) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [
          r.id,
          r.companyId,
          r.createdByUserId,
          r.orderNumber,
          r.createdAt,
          r.status,
          r.integrationStatus,
        ],
      );
    await f.pool.query(
      "INSERT INTO customer_sales_assignments(id,company_id,sales_staff_user_id,assigned_by_user_id,is_primary,active,created_at) VALUES($1,$2,$3,$4,true,true,$5)",
      [
        f.assignment.id,
        company,
        f.assignment.salesStaffUserId,
        f.assignment.assignedByUserId,
        f.assignment.createdAt,
      ],
    );
  }
  f.repo =
    provider === "json"
      ? createJsonDashboard(f.security, f.now)
      : createPostgresDashboard(f.pool, f.now);
  f.service = createDashboard(f.repo);
  f.actor = async (i = 0) =>
    createAuthorization(f.auth.authenticateAccess).admit(
      (await f.login(i)).accessToken,
      "profile.read",
    );
  f.http = createApp({
    sessions: f.auth,
    sessionLogin: f.auth.login,
    login: async () => {
      throw Error("Unused legacy login");
    },
    dashboard: f.service,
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
  f.changeAssignment = async (patch) => {
    f.assignment = { ...f.assignment, ...patch };
    if (provider === "json")
      await f.security.run(() =>
        writeFile(
          join(f.directory, "customer_sales_assignments.json"),
          JSON.stringify([f.assignment]),
        ),
      );
    else
      for (const [k, v] of Object.entries(patch))
        await f.pool.query(
          "UPDATE customer_sales_assignments SET " +
            {
              active: "active",
              isPrimary: "is_primary",
              createdAt: "created_at",
              endedAt: "ended_at",
            }[k] +
            "=$1 WHERE id=$2",
          [v, f.assignment.id],
        );
  };
  f.companyStatus = async (status) => {
    if (provider === "json")
      await f.security.run(async () => {
        const rows = await f.security.store.read("companies");
        await f.security.store.replace(
          "companies",
          rows.map((r) => (r.id === company ? { ...r, status } : r)),
        );
      });
    else
      await f.pool.query("UPDATE companies SET status=$1 WHERE id=$2", [
        status,
        company,
      ]);
  };
  return f;
}
