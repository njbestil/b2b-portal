import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { businessFixture } from "./order-business-fixture.mjs";
import { Client } from "pg";
/** Offline setup only. After launch the real Portal entry process owns all writes. */
export async function criticalEntryFixture(t, provider) {
  const cleanup = [];
  let stop = async () => {};
  t.after(async () => {
    await stop();
    for (const fn of cleanup.reverse()) await fn();
  });
  let database = "";
  let databaseAdmin, databaseName;
  if (provider === "postgresql") {
    databaseAdmin = new Client({
      connectionString: process.env.B2B_TEST_MIGRATIONS_DATABASE_URL,
    });
    await databaseAdmin.connect();
    cleanup.push(async () => {
      try {
        if (databaseName)
          await databaseAdmin.query('DROP DATABASE "' + databaseName + '"');
      } finally {
        await databaseAdmin.end();
      }
    });
    databaseName = "b2b_critical_" + randomUUID().replaceAll("-", "");
    await databaseAdmin.query('CREATE DATABASE "' + databaseName + '"');
    const url = new URL(process.env.B2B_TEST_MIGRATIONS_DATABASE_URL);
    url.pathname = "/" + databaseName;
    url.searchParams.delete("options");
    database = url.toString();
  }
  const f = await businessFixture(
    { after: (fn) => cleanup.push(fn) },
    provider,
    database || undefined,
  );
  if (databaseAdmin) {
    const schema = f.pool.options.options.replace("-c search_path=", "");
    if (!/^b2b_password_[a-f0-9]{32}$/.test(schema))
      throw Error("Invalid synthetic schema.");
    await databaseAdmin.query(
      'ALTER DATABASE "' +
        databaseName +
        '" SET search_path TO "' +
        schema +
        '"',
    );
  }
  const company = f.data.companies[0].id,
    sales = f.data.users[1].id,
    admin = f.data.users[0].id,
    assignmentId = randomUUID();
  if (provider === "json")
    await writeFile(
      join(f.directory, "customer_sales_assignments.json"),
      JSON.stringify([
        {
          id: assignmentId,
          companyId: company,
          salesStaffUserId: sales,
          assignedByUserId: admin,
          isPrimary: true,
          active: true,
          createdAt: new Date(f.now() - 1000).toISOString(),
          endedAt: null,
        },
      ]),
    );
  else {
    await f.pool.query(
      "INSERT INTO customer_sales_assignments(id,company_id,sales_staff_user_id,assigned_by_user_id,is_primary,active,created_at) VALUES($1,$2,$3,$4,true,true,$5)",
      [assignmentId, company, sales, admin, new Date(f.now() - 1000)],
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
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const child = spawn(process.execPath, ["dist/index.js"], {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      NODE_ENV: "test",
      API_HOST: "127.0.0.1",
      API_PORT: String(port),
      JSON_DATA_DIR: f.directory,
      DATABASE_URL: database,
      STORAGE_STARTUP_TIMEOUT_MS: "5000",
      ERP_BASE_URL:
        "http://127.0.0.1:" + f.server.address().port + "/mock-erp/v1/",
      ERP_TIMEOUT_MS: "5000",
      SUBMISSION_MINIMUM_AMOUNT: "27.5",
      SUBMISSION_MINIMUM_CURRENCY: "AED",
      AUTH_JWT_ISSUER: "critical-entry",
      AUTH_JWT_AUDIENCE: "critical-entry",
      AUTH_JWT_ACTIVE_KID: "synthetic",
      AUTH_JWT_KEYS: JSON.stringify({
        synthetic: Buffer.alloc(32, 37).toString("base64url"),
      }),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.resume();
  child.stderr.resume();
  let stopped = false;
  stop = async () => {
    if (stopped) return;
    stopped = true;
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
  };
  f.stop = stop;
  f.url = "http://127.0.0.1:" + port;
  f.company = company;
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null || child.signalCode !== null)
      throw Error("Synthetic API entry exited before readiness.");
    try {
      const r = await fetch(f.url + "/health", {
        signal: AbortSignal.timeout(1000),
      });
      if (r.ok) {
        const body = await r.json();
        if (body.data.storage.provider !== provider)
          throw Error("Unexpected selected storage provider.");
        return f;
      }
    } catch (e) {
      if (e.message === "Unexpected selected storage provider.") throw e;
    }
    await delay(50);
  }
  throw Error("Synthetic API entry did not become ready.");
}
