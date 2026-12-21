import type { Pool } from "pg";
const activitySql = `SELECT (o.created_at AT TIME ZONE 'Asia/Dubai')::date::text AS day,
 o.company_id AS "companyId",c.legal_name AS "companyName",o.order_status AS status,
 count(*)::int AS count, sum(o.total_amount)::text AS amount,o.currency
 FROM orders o JOIN companies c ON c.id=o.company_id
 WHERE o.order_status<>'DRAFT' AND o.created_at >=
 ((($1::timestamptz AT TIME ZONE 'Asia/Dubai')::date-179)::timestamp AT TIME ZONE 'Asia/Dubai')
 GROUP BY 1,2,3,4,o.currency,(o.total_amount IS NULL)`;
const operationsSql = `SELECT
 (SELECT count(*)::int FROM companies c WHERE status='ACTIVE' AND NOT EXISTS
 (SELECT 1 FROM customer_sales_assignments a WHERE a.company_id=c.id AND a.active AND a.is_primary AND a.ended_at IS NULL AND a.created_at<=$1::timestamptz)) AS unassigned,
 (SELECT count(*)::int FROM order_cancellation_requests WHERE status='PENDING') AS cancellations,
 (SELECT jsonb_build_object('id',order_id,'companyId',company_id,'createdAt',created_at)
 FROM order_cancellation_requests WHERE status='PENDING' ORDER BY created_at,id LIMIT 1) AS "oldestCancellation",
 (SELECT max(synced_at) FROM products) AS "lastSync",
 count(*) FILTER(WHERE integration_status='FAILED')::int AS failed,
 count(*) FILTER(WHERE integration_status='RETRYING')::int AS retrying,
 min(created_at) FILTER(WHERE integration_status='FAILED') AS "oldestFailure",
 min(created_at) FILTER(WHERE order_status='PENDING_CUSTOMER_CONFIRMATION') AS "oldestConfirmation"
 FROM orders`;
import type { DashboardRepository } from "../repositories/dashboard.js";
import { withSecurityAccount } from "./postgres-security.js";
import { lockedSession } from "./postgres-sessions.js";
import { currentProfileActor } from "./self-profile-state.js";
import { DashboardError } from "../services/dashboard.js";
import { SessionError } from "../services/session-state.js";
import { pendingApplicationBundle } from "./postgres-application-reviews.js";
import { checkedPending } from "../services/applications.js";
import { pendingReview } from "./application-review-state.js";
const cardDetailsSql = `WITH today AS (
 SELECT currency,total_amount FROM orders WHERE order_status<>'DRAFT'
 AND (created_at AT TIME ZONE 'Asia/Dubai')::date=($1::timestamptz AT TIME ZONE 'Asia/Dubai')::date
)
SELECT jsonb_build_object(
 'companiesAddedThisMonth',(SELECT count(*) FROM companies WHERE status='ACTIVE'
 AND created_at >= (date_trunc('month',$1::timestamptz AT TIME ZONE 'Asia/Dubai') AT TIME ZONE 'Asia/Dubai') AND created_at <= $1::timestamptz),
 'retryableExceptions',(SELECT count(DISTINCT t.order_id) FROM integration_transactions t JOIN orders o ON o.id=t.order_id AND o.company_id=t.company_id JOIN companies c ON c.id=o.company_id
 WHERE c.status='ACTIVE' AND o.order_status='SUBMITTED' AND o.integration_status='FAILED' AND o.erp_order_reference IS NULL AND t.operation='ORDER_SUBMISSION' AND t.status='FAILED' AND t.retryable
 AND t.error_code IN ('ERP_TEMPORARY_FAILURE','ERP_UNAVAILABLE','ERP_TIMEOUT') AND t.response_payload->>'outcome'='rejected' AND t.response_payload->>'code'=t.error_code),
 'todayOrderValue',(SELECT CASE WHEN count(*)>0 AND count(total_amount)=count(*) AND count(currency)=count(*) AND count(DISTINCT currency)=1
 THEN jsonb_build_object('amount',sum(total_amount)::text,'currency',min(currency)) ELSE NULL END FROM today)
) AS details`;
const sql = `WITH scoped_companies AS MATERIALIZED (
 SELECT c.id,c.legal_name,c.status FROM companies c WHERE $1='INTERNAL_ADMIN'
 OR ($1 IN ('CUSTOMER_ADMIN','CUSTOMER_USER') AND c.id=$2::uuid AND c.status='ACTIVE')
 OR ($1='SALES_STAFF' AND c.status='ACTIVE' AND EXISTS(SELECT 1 FROM customer_sales_assignments a WHERE a.company_id=c.id AND a.sales_staff_user_id=$3::uuid AND a.active AND a.is_primary AND a.ended_at IS NULL AND a.created_at <= $4::timestamptz))
), matching AS MATERIALIZED (
 SELECT o.id,o.company_id AS "companyId",c.legal_name AS "companyName",o.order_number AS "orderNumber",o.created_at AS "createdAt",o.order_status AS status,o.integration_status AS "integrationStatus",
 CASE WHEN o.total_amount IS NOT NULL AND o.currency IS NOT NULL THEN jsonb_build_object('amount',o.total_amount::text,'currency',o.currency) END AS total
 FROM orders o JOIN scoped_companies c ON c.id=o.company_id
)
SELECT jsonb_build_object(
 'companies',(SELECT count(*) FROM scoped_companies),'activeCompanies',(SELECT count(*) FROM scoped_companies WHERE status='ACTIVE'),'pendingCompanies',(SELECT count(*) FROM scoped_companies WHERE status='PENDING'),
 'orders',count(*),'ordersToday',count(*) FILTER(WHERE status<>'DRAFT' AND ("createdAt" AT TIME ZONE 'Asia/Dubai')::date=($4::timestamptz AT TIME ZONE 'Asia/Dubai')::date),'openOrders',count(*) FILTER(WHERE status IN ('PENDING_CUSTOMER_CONFIRMATION','SUBMITTED','CONFIRMED','FULFILLING')),'fulfillingOrders',count(*) FILTER(WHERE status='FULFILLING'),'awaitingConfirmation',count(*) FILTER(WHERE status='PENDING_CUSTOMER_CONFIRMATION'),'deliveredOrders',count(*) FILTER(WHERE status='DELIVERED'),'erpExceptions',count(*) FILTER(WHERE "integrationStatus" IN ('FAILED','RETRYING'))) AS counts,
 coalesce((SELECT jsonb_agg(t ORDER BY t."createdAt" DESC,t.id) FROM(SELECT * FROM matching WHERE status<>'DRAFT' ORDER BY "createdAt" DESC,id LIMIT 6)t),'[]'::jsonb) AS recent,
 coalesce((SELECT jsonb_agg(t ORDER BY t."createdAt" DESC,t.id) FROM(SELECT * FROM matching WHERE status<>'DRAFT' AND (status='PENDING_CUSTOMER_CONFIRMATION' OR ($1<>'INTERNAL_ADMIN' AND "integrationStatus" IN ('FAILED','RETRYING'))) ORDER BY "createdAt" DESC,id LIMIT 5)t),'[]'::jsonb) AS attention,
 CASE WHEN $1='INTERNAL_ADMIN' THEN coalesce((SELECT jsonb_agg(t ORDER BY t."updatedAt" DESC,t.id) FROM (
 SELECT t.id,c.legal_name AS "companyName",o.order_number AS "orderNumber",t.status,t.updated_at AS "updatedAt"
 FROM integration_transactions t JOIN scoped_companies c ON c.id=t.company_id JOIN orders o ON o.id=t.order_id AND o.company_id=t.company_id
 WHERE t.status IN ('FAILED','RETRYING') ORDER BY t.updated_at DESC,t.id LIMIT 5
 )t),'[]'::jsonb) ELSE NULL END AS "erpExceptions" FROM matching`;
export function createPostgresDashboard(
  pool: Pool,
  now = Date.now,
): DashboardRepository {
  return {
    read: async (a, filter) => {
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
          if (filter && a.role === "INTERNAL_ADMIN") {
            const filtered = await c.query(
              `SELECT o.id,o.company_id AS "companyId",c.legal_name AS "companyName",o.order_number AS "orderNumber",o.created_at AS "createdAt",o.order_status AS status,o.integration_status AS "integrationStatus",
            CASE WHEN o.total_amount IS NOT NULL AND o.currency IS NOT NULL THEN jsonb_build_object('amount',o.total_amount::text,'currency',o.currency) END AS total,
            count(*) OVER()::int AS count
            FROM orders o JOIN companies c ON o.company_id=c.id
            WHERE o.order_status<>'DRAFT' AND o.created_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Dubai')
            AND o.created_at < (($2::date+1)::timestamp AT TIME ZONE 'Asia/Dubai')
            AND ($3::text IS NULL OR o.order_status=$3)
            ORDER BY o.created_at DESC,o.id LIMIT $5 OFFSET $4`,
              [
                filter.from,
                filter.to,
                filter.status,
                filter.offset,
                filter.limit ?? 6,
              ],
            );
            r.recent = filtered.rows.map((row) => ({
              ...row,
              createdAt: row.createdAt.toISOString(),
            }));
            r.filteredCount = filtered.rows[0]?.count ?? 0;
          }
          let cardDetails;
          if (a.role === "INTERNAL_ADMIN") {
            const details = (await c.query(cardDetailsSql, [observedAt]))
              .rows[0].details;
            const applications = (
              await c.query(pendingApplicationBundle)
            ).rows.map((row) =>
              pendingReview(
                checkedPending({
                  ...row,
                  createdAt: row.createdAt.toISOString(),
                }),
              ),
            );
            cardDetails = {
              ...details,
              applicationsRequiringReview: applications.length,
            };
            if (!filter) {
              r.groups = (await c.query(activitySql, [observedAt])).rows;
              const ops = (await c.query(operationsSql, [observedAt])).rows[0];
              r.operations = {
                ...ops,
                oldestApplication:
                  applications.map((app) => app.createdAt).sort()[0] ?? null,
              };
            }
          }
          admit();
          return { observedAt, ...r, ...(cardDetails ? { cardDetails } : {}) };
        });
      } catch (e) {
        if (e instanceof SessionError || e instanceof DashboardError) throw e;
        throw new DashboardError();
      }
    },
  };
}
