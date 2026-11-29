import type { Pool } from "pg";
import type { AuditQueryRepository } from "../repositories/audit-query.js";
import type { AuditRecord } from "../repositories/audit.js";
import { checkedAuditQuery, AuditQueryError } from "../services/audit-query.js";
import { checkedAudit } from "../services/audit.js";
import { SessionError } from "../services/session-state.js";
import { withSecurityAccount } from "./postgres-security.js";
import { lockedSession } from "./postgres-sessions.js";
import { auditQueryActor } from "./audit-query-state.js";
export function createPostgresAuditQuery(
  pool: Pool,
  now = Date.now,
): AuditQueryRepository {
  return {
    async list(actor, input) {
      const q = checkedAuditQuery(input);
      try {
        return await withSecurityAccount(
          pool,
          actor.userId,
          async (client, account) => {
            await client.query("SET LOCAL statement_timeout='3s'");
            const session = await lockedSession(client, actor.sessionId);
            const check = () => auditQueryActor(actor, account, session, now());
            check();
            const { rows } = await client.query<{
              total: number;
              items: AuditRecord[];
            }>(
              `
        WITH matching AS MATERIALIZED (
          SELECT id,company_id AS "companyId",actor_user_id AS "actorUserId",actor_role AS "actorRole",action,target_type AS "targetType",target_id AS "targetId",metadata,created_at AS "createdAt"
          FROM audit_logs WHERE ($1::uuid IS NULL OR actor_user_id=$1) AND ($2::uuid IS NULL OR company_id=$2) AND ($3::uuid IS NULL OR target_id=$3) AND ($4::text IS NULL OR actor_role=$4) AND ($5::text IS NULL OR action=$5) AND ($6::text IS NULL OR target_type=$6) AND ($7::timestamptz IS NULL OR created_at >= $7) AND ($8::timestamptz IS NULL OR created_at <= $8)
        ), page AS (SELECT * FROM matching ORDER BY "createdAt" DESC,id ASC LIMIT $9 OFFSET $10)
        SELECT (SELECT count(*)::integer FROM matching) AS total,COALESCE((SELECT jsonb_agg(p ORDER BY p."createdAt" DESC,p.id ASC) FROM page p),'[]'::jsonb) AS items`,
              [
                q.actorUserId ?? null,
                q.companyId ?? null,
                q.targetId ?? null,
                q.actorRole ?? null,
                q.action ?? null,
                q.targetType ?? null,
                q.from ?? null,
                q.to ?? null,
                q.limit,
                q.offset,
              ],
            );
            check();
            return {
              total: rows[0]!.total,
              items: rows[0]!.items.map((r) =>
                checkedAudit({
                  ...r,
                  createdAt: new Date(r.createdAt).toISOString(),
                }),
              ),
            };
          },
        );
      } catch (e) {
        if (e instanceof SessionError) throw e;
        throw new AuditQueryError("unavailable");
      }
    },
  };
}
