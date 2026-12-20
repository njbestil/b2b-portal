import type { Pool, PoolClient } from "pg";
import type {
  BusinessNotificationSource,
  NotificationSourceRecord,
  NotificationCursor,
  NotificationUser,
} from "../repositories/business-notifications.js";
import type { StoredConfirmation } from "../repositories/confirmation-requests.js";
import type { ApplicationDecision } from "../repositories/application-reviews.js";
import { createPostgresNotifications } from "./postgres-notifications.js";
import { NotificationError } from "../services/notifications.js";
import {
  notificationCursor,
  referencedNotificationUsers,
} from "../services/business-notifications.js";
import {
  notificationApplication,
  notificationConfirmation,
  notificationSnapshot,
  nextNotificationCursor,
} from "./business-notification-records.js";
type Row = Record<string, unknown> & { id: string };
const iso = (value: unknown) =>
  value instanceof Date ? value.toISOString() : (value as string);
const queries = [
  `SELECT company_id AS id,record FROM application_reviews WHERE ($1::uuid IS NULL OR company_id>$1) AND ($2::uuid[] IS NULL OR company_id=ANY($2)) ORDER BY company_id LIMIT 50`,
  `SELECT DISTINCT ON(target_id) target_id AS id,company_id AS "companyId",target_id AS "userId",actor_user_id AS "actorId",created_at AS at FROM audit_logs WHERE action='user.created' AND target_type='user' AND actor_role='CUSTOMER_ADMIN' AND company_id IS NOT NULL AND target_id IS NOT NULL AND ($1::uuid IS NULL OR target_id>$1) AND ($2::uuid[] IS NULL OR target_id=ANY($2)) ORDER BY target_id,created_at,id LIMIT 50`,
  `SELECT c.id,c.company_id AS "companyId",c.order_id AS "orderId",c.customer_user_id AS "customerUserId",c.status,c.decided_by_user_id AS "decidedByUserId",c.reason,c.created_at AS "createdAt",c.decided_at AS "decidedAt",c.request_fingerprint AS fingerprint,coalesce(o.draft_owner_id,o.created_by_user_id) AS "creatorId" FROM order_confirmations c JOIN orders o ON o.company_id=c.company_id AND o.id=c.order_id WHERE ($1::uuid IS NULL OR c.id>$1) AND ($2::uuid[] IS NULL OR c.id=ANY($2)) ORDER BY c.id LIMIT 50`,
  `SELECT id,company_id AS "companyId",created_by_user_id AS "creatorId",order_status AS status,integration_status AS "integrationStatus",created_at AS at,erp_order_reference AS "erpReference",order_snapshot AS snapshot FROM orders WHERE order_snapshot IS NOT NULL AND ($1::uuid IS NULL OR id>$1) AND ($2::uuid[] IS NULL OR id=ANY($2)) ORDER BY id LIMIT 50`,
  `SELECT c.id,c.company_id AS "companyId",c.order_id AS "orderId",c.requested_by_user_id AS "requesterId",c.status,c.created_at AS at,c.decided_at AS "decidedAt",o.created_by_user_id AS "creatorId",o.order_snapshot AS snapshot FROM order_cancellation_requests c JOIN orders o ON o.company_id=c.company_id AND o.id=c.order_id WHERE ($1::uuid IS NULL OR c.id>$1) AND ($2::uuid[] IS NULL OR c.id=ANY($2)) ORDER BY c.id LIMIT 50`,
];
function normalize(
  kind: NotificationCursor["kind"],
  r: Row,
): NotificationSourceRecord {
  if (kind === 0) {
    const a = notificationApplication(r.record as ApplicationDecision);
    if (a.id !== r.id) throw Error();
    return a;
  }
  if (kind === 1)
    return {
      kind: "user",
      id: r.id,
      companyId: r.companyId as string,
      userId: r.userId as string,
      actorId: r.actorId as string,
      at: iso(r.at),
    };
  if (kind === 2) {
    const { creatorId, decidedAt, decidedByUserId, reason, ...raw } = r;
    return notificationConfirmation(
      {
        ...raw,
        createdAt: iso(r.createdAt),
        ...(r.status === "PENDING"
          ? {}
          : {
              decidedAt: decidedAt ? iso(decidedAt) : null,
              decidedByUserId,
              reason,
            }),
      } as StoredConfirmation,
      creatorId as string,
    );
  }
  if (kind === 3)
    return {
      kind: "order",
      id: r.id,
      companyId: r.companyId as string,
      creatorId: r.creatorId as string,
      status: r.status as string,
      integrationStatus: r.integrationStatus as string,
      at: iso(r.at),
      erpReference: r.erpReference as string | null,
      snapshot: notificationSnapshot(r.snapshot),
    };
  return {
    kind: "cancellation",
    id: r.id,
    companyId: r.companyId as string,
    orderId: r.orderId as string,
    requesterId: r.requesterId as string,
    status: r.status as "PENDING" | "APPROVED" | "REJECTED",
    at: iso(r.at),
    decidedAt: r.decidedAt ? iso(r.decidedAt) : null,
    creatorId: r.creatorId as string,
    snapshot: notificationSnapshot(r.snapshot),
  };
}
export function createPostgresBusinessNotifications(
  pool: Pool,
  now = Date.now,
): BusinessNotificationSource {
  return {
    async runPage(input, work) {
      const cursor = notificationCursor(input);
      let client: PoolClient;
      try {
        client = await pool.connect();
      } catch {
        throw new NotificationError("storage_failed");
      }
      let broken = false;
      const error = () => {
        broken = true;
      };
      client.on("error", error);
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL statement_timeout='3s'");
        await client.query("SET LOCAL lock_timeout='2s'");
        const first = (
          await client.query<Row>(queries[cursor.kind]!, [cursor.after, null])
        ).rows;
        const initial = first.map((r) => normalize(cursor.kind, r)),
          companyIds = [...new Set(initial.map((r) => r.companyId))].sort(),
          userIds = [
            ...new Set(initial.flatMap(referencedNotificationUsers)),
          ].sort();
        const companies = (
          await client.query<{ id: string; status: string }>(
            "SELECT id,status FROM companies WHERE id=ANY($1::uuid[]) ORDER BY id FOR SHARE",
            [companyIds],
          )
        ).rows;
        const users = (
          await client.query<NotificationUser>(
            'SELECT id,company_id AS "companyId",role,status FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR SHARE',
            [userIds],
          )
        ).rows;
        const assignments = (
          await client.query<{ companyId: string; userId: string }>(
            `SELECT company_id AS "companyId",sales_staff_user_id AS "userId" FROM customer_sales_assignments WHERE company_id=ANY($1::uuid[]) AND is_primary AND active AND ended_at IS NULL AND created_at <= $2 ORDER BY company_id,id FOR SHARE`,
            [companyIds, new Date(now())],
          )
        ).rows;
        const orderIds = initial
          .flatMap((r) =>
            r.kind === "order"
              ? [r.id]
              : r.kind === "confirmation" || r.kind === "cancellation"
                ? [r.orderId]
                : [],
          )
          .sort();
        await client.query(
          "SELECT id FROM orders WHERE id=ANY($1::uuid[]) ORDER BY id FOR SHARE",
          [orderIds],
        );
        const rows = first.length
          ? (
              await client.query<Row>(queries[cursor.kind]!, [
                cursor.after,
                first.map((r) => r.id),
              ])
            ).rows
          : [];
        const records = rows.map((r) => normalize(cursor.kind, r));
        await work(
          records.map((record) => {
            const primary = assignments.filter(
              (a) => a.companyId === record.companyId,
            );
            return {
              record,
              company: companies.find((c) => c.id === record.companyId) ?? null,
              users,
              primarySalesId: primary.length === 1 ? primary[0]!.userId : null,
            };
          }),
          createPostgresNotifications(client),
        );
        if (broken) throw Error();
        await client.query("COMMIT");
        return nextNotificationCursor(
          cursor,
          first.map((r) => r.id),
        );
      } catch {
        await client.query("ROLLBACK").catch(() => {
          broken = true;
        });
        throw new NotificationError("storage_failed");
      } finally {
        client.off("error", error);
        client.release(broken);
      }
    },
  };
}
