import type { Pool } from "pg";
import type { DashboardRepository } from "../repositories/dashboard.js";
import { withSecurityAccount } from "./postgres-security.js";
import { lockedSession } from "./postgres-sessions.js";
import { currentProfileActor } from "./self-profile-state.js";
import { DashboardError } from "../services/dashboard.js";
import { SessionError } from "../services/session-state.js";
const sql = `WITH scoped_companies AS MATERIALIZED (
 SELECT c.id,c.legal_name,c.status FROM companies c WHERE $1='INTERNAL_ADMIN'
 OR ($1 IN ('CUSTOMER_ADMIN','CUSTOMER_USER') AND c.id=$2::uuid AND c.status='ACTIVE')
 OR ($1='SALES_STAFF' AND c.status='ACTIVE' AND EXISTS(SELECT 1 FROM customer_sales_assignments a WHERE a.company_id=c.id AND a.sales_staff_user_id=$3::uuid AND a.active AND a.is_primary AND a.ended_at IS NULL AND a.created_at <= $4::timestamptz))
), matching AS MATERIALIZED (
 SELECT o.id,o.company_id AS "companyId",c.legal_name AS "companyName",o.order_number AS "orderNumber",o.created_at AS "createdAt",o.order_status AS status,o.integration_status AS "integrationStatus" FROM orders o JOIN scoped_companies c ON c.id=o.company_id
)
SELECT jsonb_build_object(
 'companies',(SELECT count(*) FROM scoped_companies),'activeCompanies',(SELECT count(*) FROM scoped_companies WHERE status='ACTIVE'),'pendingCompanies',(SELECT count(*) FROM scoped_companies WHERE status='PENDING'),
 'orders',count(*),'openOrders',count(*) FILTER(WHERE status IN ('PENDING_CUSTOMER_CONFIRMATION','SUBMITTED','CONFIRMED','FULFILLING')),'fulfillingOrders',count(*) FILTER(WHERE status='FULFILLING'),'awaitingConfirmation',count(*) FILTER(WHERE status='PENDING_CUSTOMER_CONFIRMATION'),'deliveredOrders',count(*) FILTER(WHERE status='DELIVERED'),'erpExceptions',count(*) FILTER(WHERE "integrationStatus" IN ('FAILED','RETRYING'))) AS counts,
 coalesce((SELECT jsonb_agg(t ORDER BY t."createdAt" DESC,t.id) FROM(SELECT * FROM matching WHERE status<>'DRAFT' ORDER BY "createdAt" DESC,id LIMIT 6)t),'[]'::jsonb) AS recent,
 coalesce((SELECT jsonb_agg(t ORDER BY t."createdAt" DESC,t.id) FROM(SELECT * FROM matching WHERE status<>'DRAFT' AND (status='PENDING_CUSTOMER_CONFIRMATION' OR "integrationStatus" IN ('FAILED','RETRYING')) ORDER BY "createdAt" DESC,id LIMIT 5)t),'[]'::jsonb) AS attention FROM matching`;
export function createPostgresDashboard(
  pool: Pool,
  now = Date.now,
): DashboardRepository {
  return {
    read: async (a) => {
      try {
        return await withSecurityAccount(pool, a.userId, async (c, u) => {
          const s = await lockedSession(c, a.sessionId),
            admit = () => {
              const user = currentProfileActor(a, u, s, now());
              if (
                ["INTERNAL_ADMIN", "SALES_STAFF"].includes(user.role) &&
                user.companyId !== null
              )
                throw new SessionError("restricted");
            };
          admit();
          if (a.role === "SALES_STAFF") {
            const invalid = (
              await c.query(
                `SELECT EXISTS(SELECT 1 FROM customer_sales_assignments WHERE active AND is_primary GROUP BY company_id HAVING count(*)>1 UNION ALL SELECT 1 FROM customer_sales_assignments WHERE active GROUP BY company_id,sales_staff_user_id HAVING count(*)>1 UNION ALL SELECT 1 FROM customer_sales_assignments WHERE active AND ended_at IS NOT NULL) AS invalid`,
              )
            ).rows[0]?.invalid;
            if (invalid) throw new DashboardError();
          }
          const observedAt = new Date(now()).toISOString(),
            r = (
              await c.query(sql, [a.role, a.companyId, a.userId, observedAt])
            ).rows[0];
          admit();
          return { observedAt, ...r };
        });
      } catch (e) {
        if (e instanceof SessionError || e instanceof DashboardError) throw e;
        throw new DashboardError();
      }
    },
  };
}
