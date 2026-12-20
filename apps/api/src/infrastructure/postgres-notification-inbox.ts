import type { Pool, PoolClient } from "pg";
import type {
  NotificationInboxRepository,
  InboxActor,
  InboxItem,
} from "../repositories/notification-inbox.js";
import {
  InboxError,
  inboxQuery,
  inboxId,
} from "../services/notification-inbox.js";
import { SessionError } from "../services/session-state.js";
import { checkedStoredNotification } from "../services/notifications.js";
import { withSecurityAccount } from "./postgres-security.js";
import { lockedSession } from "./postgres-sessions.js";
import { inboxActor } from "./notification-inbox-state.js";
export function createPostgresNotificationInbox(
  pool: Pool,
  now = Date.now,
): NotificationInboxRepository {
  async function run<T>(
    actor: InboxActor,
    work: (client: PoolClient, check: () => void) => Promise<T>,
  ) {
    try {
      return await withSecurityAccount(
        pool,
        actor.userId,
        async (client, account) => {
          await client.query("SET LOCAL statement_timeout='3s'");
          const session = await lockedSession(client, actor.sessionId),
            check = () => inboxActor(actor, account, session, now());
          check();
          const result = await work(client, check);
          check();
          return result;
        },
      );
    } catch (e) {
      if (e instanceof SessionError || e instanceof InboxError) throw e;
      throw new InboxError("unavailable");
    }
  }
  return {
    async list(actor, input) {
      const q = inboxQuery(input);
      return run(actor, async (client) => {
        const { rows } = await client.query<{
          items: InboxItem[];
          total: number;
          unread: number;
        }>(
          `
        WITH own AS MATERIALIZED (SELECT * FROM notifications WHERE user_id=$1),
        matching AS MATERIALIZED (SELECT * FROM own WHERE $2='all' OR ($2='read')=(read_at IS NOT NULL)),
        page AS (SELECT * FROM matching ORDER BY created_at DESC,id ASC LIMIT $3 OFFSET $4),
        projected AS (
          SELECT n.id,n.user_id AS "userId",n.type,n.title,n.message,n.target_type AS "targetType",n.target_id AS "targetId",n.created_at AS "createdAt",n.read_at AS "readAt",
          CASE WHEN c.status='ACTIVE' AND (
            ($5='INTERNAL_ADMIN' AND $6::uuid IS NULL AND o.id IS NOT NULL) OR
            ($5 IN ('CUSTOMER_ADMIN','CUSTOMER_USER') AND c.id=$6::uuid) OR
            ($5='SALES_STAFF' AND o.id IS NOT NULL AND
             (SELECT count(*) FROM customer_sales_assignments a WHERE a.company_id=c.id AND a.active AND a.is_primary)=1 AND
             EXISTS(SELECT 1 FROM customer_sales_assignments a WHERE a.company_id=c.id AND a.sales_staff_user_id=$1 AND a.active AND a.is_primary AND a.ended_at IS NULL AND a.created_at<=$7::timestamptz) AND
             NOT EXISTS(SELECT 1 FROM customer_sales_assignments a WHERE a.company_id=c.id AND a.active GROUP BY a.sales_staff_user_id HAVING count(*)>1))
          ) THEN jsonb_build_object('companyId',c.id,'orderStatus',o.order_status) ELSE NULL END AS destination
          FROM page n LEFT JOIN orders o ON n.target_type='order' AND o.id=n.target_id
          LEFT JOIN users u ON n.target_type='user' AND u.id=n.target_id
          LEFT JOIN companies c ON c.id=COALESCE(o.company_id,u.company_id,CASE WHEN n.target_type='company' THEN n.target_id END)
        )
        SELECT (SELECT count(*)::integer FROM matching) AS total,(SELECT count(*)::integer FROM own WHERE read_at IS NULL) AS unread,
          COALESCE((SELECT jsonb_agg(p ORDER BY p."createdAt" DESC,p.id ASC) FROM projected p),'[]'::jsonb) AS items`,
          [
            actor.userId,
            q.state,
            q.limit,
            q.offset,
            actor.role,
            actor.companyId,
            new Date(now()).toISOString(),
          ],
        );
        const result = rows[0]!;
        return {
          ...result,
          items: result.items.map((r) => {
            const { destination, ...raw } = r;
            return {
              ...checkedStoredNotification({
                ...raw,
                createdAt: new Date(raw.createdAt).toISOString(),
                readAt:
                  raw.readAt === null
                    ? null
                    : new Date(raw.readAt).toISOString(),
              }),
              destination,
            };
          }),
        };
      });
    },
    async mark(actor, input, read) {
      const id = input === null ? null : inboxId(input);
      return run(actor, async (client, check) => {
        const result = await client.query(
          "UPDATE notifications SET read_at=CASE WHEN $3::boolean THEN COALESCE(read_at,GREATEST(created_at,$4::timestamptz)) ELSE NULL END WHERE user_id=$1 AND ($2::uuid IS NULL OR id=$2)",
          [actor.userId, id, read, new Date(now()).toISOString()],
        );
        check();
        if (id && result.rowCount === 0) throw new InboxError("not_found");
      });
    },
  };
}
