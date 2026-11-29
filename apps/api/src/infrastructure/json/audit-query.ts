import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AuditQueryRepository } from "../../repositories/audit-query.js";
import {
  checkedAuditQuery,
  AuditQueryError,
} from "../../services/audit-query.js";
import { checkedAudit } from "../../services/audit.js";
import { SessionError } from "../../services/session-state.js";
import { auditQueryActor } from "../audit-query-state.js";
import type { JsonSecurityCoordinator } from "./security.js";
import { readJsonSecurityAccount } from "./security-account.js";
import { createJsonSessionFile } from "./session-file.js";
export function createJsonAuditQuery(
  security: JsonSecurityCoordinator,
  now = Date.now,
): AuditQueryRepository {
  return {
    async list(actor, input) {
      const q = checkedAuditQuery(input);
      try {
        return await security.run(async () => {
          const account = await readJsonSecurityAccount(security, actor.userId),
            sessions = await createJsonSessionFile(security.directory).read();
          const check = () =>
            auditQueryActor(
              actor,
              account,
              sessions.find((s) => s.id === actor.sessionId) ?? null,
              now(),
            );
          check();
          const path = join(security.directory, "audit_logs.json");
          let content = "[]";
          try {
            const s = await lstat(path);
            if (!s.isFile() || s.isSymbolicLink() || s.size > 10 * 1024 * 1024)
              throw new Error();
            content = new TextDecoder("utf-8", { fatal: true }).decode(
              await readFile(path),
            );
          } catch (e) {
            if (!(
              e &&
              typeof e === "object" &&
              "code" in e &&
              e.code === "ENOENT"
            ))
              throw e;
          }
          const raw: unknown = JSON.parse(content);
          if (!Array.isArray(raw)) throw new Error();
          const all = raw.map(checkedAudit);
          if (new Set(all.map((r) => r.id)).size !== all.length)
            throw new Error();
          const matching = all
            .filter(
              (r) =>
                (!q.actorUserId || r.actorUserId === q.actorUserId) &&
                (!q.companyId || r.companyId === q.companyId) &&
                (!q.targetId || r.targetId === q.targetId) &&
                (!q.actorRole || r.actorRole === q.actorRole) &&
                (!q.action || r.action === q.action) &&
                (!q.targetType || r.targetType === q.targetType) &&
                (!q.from || r.createdAt >= q.from) &&
                (!q.to || r.createdAt <= q.to),
            )
            .sort(
              (a, b) =>
                b.createdAt.localeCompare(a.createdAt) ||
                a.id.localeCompare(b.id),
            );
          check();
          return {
            items: matching.slice(q.offset, q.offset + q.limit),
            total: matching.length,
          };
        });
      } catch (e) {
        if (e instanceof SessionError) throw e;
        throw new AuditQueryError("unavailable");
      }
    },
  };
}
