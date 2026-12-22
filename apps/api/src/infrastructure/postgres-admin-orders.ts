import type { Pool, PoolClient } from "pg";
import type {
  AdminOrderRepository,
  AdminOrderRecord,
} from "../repositories/admin-orders.js";
import type { AdminCompanyActor } from "../repositories/admin-companies.js";
import { withSecurityAccount } from "./postgres-security.js";
import { lockedSession } from "./postgres-sessions.js";
import { adminCompanyActor } from "./admin-company-state.js";
import { SessionError } from "../services/session-state.js";
import { AccountStatusError } from "../services/account-status.js";
import { AdminOrderError } from "../services/admin-orders.js";
import { confirmedOrderApproverSql } from "./confirmed-order-owner.js";
const fields = `id,company_id AS "companyId",created_by_user_id AS "createdByUserId",order_number AS "orderNumber",created_at AS "createdAt",order_status AS status,integration_status AS "integrationStatus"`;
export function createPostgresAdminOrders(
  pool: Pool,
  now = Date.now,
): AdminOrderRepository {
  const run = async <T>(
    a: AdminCompanyActor,
    company: string | null,
    work: (c: PoolClient) => Promise<T>,
  ) => {
    try {
      return await withSecurityAccount(pool, a.userId, async (c, u) => {
        const s = await lockedSession(c, a.sessionId);
        const admit = () => {
          adminCompanyActor(a, u, s, now());
          if (u?.companyId !== null) throw new AccountStatusError("forbidden");
        };
        admit();
        if (
          company !== null &&
          !(await c.query("SELECT id FROM companies WHERE id=$1", [company]))
            .rowCount
        )
          throw new AdminOrderError("not_found");
        const result = await work(c);
        admit();
        return result;
      });
    } catch (e) {
      if (
        e instanceof SessionError ||
        e instanceof AccountStatusError ||
        e instanceof AdminOrderError
      )
        throw e;
      throw new AdminOrderError("unavailable");
    }
  };
  return {
    list: (a, company, p, f) =>
      run(a, company, async (c) => {
        const rows = (
          await c.query(
            `WITH base AS (SELECT ${fields},(SELECT legal_name FROM companies WHERE id=orders.company_id) AS customer,
 (SELECT display_name FROM users WHERE id=orders.created_by_user_id AND (company_id=orders.company_id OR company_id IS NULL)) AS "creatorName",
 creation_origin->>'source' AS source,order_snapshot->>'total' AS amount,order_snapshot->>'currency' AS currency FROM orders WHERE ($1::uuid IS NULL OR company_id=$1)
        AND ($2::text IS NULL OR strpos(lower(normalize(coalesce(order_number,''),NFKC)),$2)>0)
        AND ($4::text IS NULL OR created_at >= ($4::date::timestamp AT TIME ZONE 'UTC'))
        AND ($5::text IS NULL OR created_at < (($5::date + 1)::timestamp AT TIME ZONE 'UTC')))
        , scoped AS MATERIALIZED (SELECT * FROM base WHERE ($8::text IS NULL OR source=$8) AND ($9::text IS NULL OR strpos(lower(normalize(coalesce("creatorName",''),NFKC)),$9)>0)),
 matching AS MATERIALIZED (SELECT * FROM scoped WHERE ($3::text[] IS NULL OR status=ANY($3::text[])))
 SELECT p.*,t.total,(SELECT jsonb_object_agg(status,n) FROM (SELECT status,count(*) n FROM scoped GROUP BY status) grouped) counts FROM (SELECT count(*)::text AS total FROM matching)t LEFT JOIN LATERAL(SELECT * FROM matching ORDER BY "createdAt" DESC,id LIMIT $6 OFFSET $7)p ON true ORDER BY p."createdAt" DESC,p.id`,
            [
              company,
              f.search ?? null,
              f.statuses ?? (f.status ? [f.status] : null),
              f.from ?? null,
              f.to ?? null,
              p.limit,
              p.offset,
              f.source ?? null,
              f.creator ?? null,
            ],
          )
        ).rows;
        return {
          counts: rows[0]?.counts ?? {},
          total: Number(rows[0]?.total),
          items: rows
            .filter((r) => r.id !== null)
            .map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
        };
      }),
    detail: (a, company, id) =>
      run(a, company, async (c) => {
        const r = (
          await c.query(
            `SELECT ${fields},delivery_address_id AS "deliveryAddressId",order_snapshot AS snapshot,${confirmedOrderApproverSql} AS "confirmedByUserId" FROM orders WHERE company_id=$1 AND id=$2 FOR SHARE`,
            [company, id],
          )
        ).rows[0];
        if (!r) return null;
        const creator =
          (
            await c.query(
              `SELECT id,display_name AS "displayName",role FROM users WHERE id=$1 AND (company_id=$2 OR (company_id IS NULL AND role IN ('SALES_STAFF','INTERNAL_ADMIN')))`,
              [r.createdByUserId, company],
            )
          ).rows[0] ?? null;
        let current = null;
        if (
          !r.snapshot &&
          ["DRAFT", "PENDING_CUSTOMER_CONFIRMATION"].includes(r.status)
        ) {
          const items = (
            await c.query(
              `SELECT id,product_id AS "productId",quantity::text FROM order_items WHERE company_id=$1 AND order_id=$2 ORDER BY id LIMIT 101`,
              [company, id],
            )
          ).rows;
          const delivery = r.deliveryAddressId
            ? ((
                await c.query(
                  `SELECT id,label,address->>'line1' AS address FROM delivery_addresses WHERE company_id=$1 AND id=$2`,
                  [company, r.deliveryAddressId],
                )
              ).rows[0] ?? null)
            : null;
          current = { items, delivery, deliveryAddressId: r.deliveryAddressId };
        }
        return {
          ...r,
          createdAt: r.createdAt.toISOString(),
          creator,
          current,
        } as AdminOrderRecord;
      }),
  };
}
