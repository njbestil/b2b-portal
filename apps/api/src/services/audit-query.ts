import type {
  AuditQuery,
  AuditQueryRepository,
} from "../repositories/audit-query.js";
import { requirePermission, type AuthorizedActor } from "./authorization.js";
import { checkedAudit } from "./audit.js";
export class AuditQueryError extends Error {
  constructor(readonly code: "invalid_input" | "unavailable") {
    super("Audit records are unavailable.");
  }
}
export function checkedAuditQuery(value: unknown): AuditQuery {
  const bad = (): never => {
    throw new AuditQueryError("invalid_input");
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return bad();
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).some(
      (k) =>
        ![
          "offset",
          "limit",
          "actorUserId",
          "companyId",
          "targetId",
          "actorRole",
          "action",
          "targetType",
          "from",
          "to",
        ].includes(k),
    )
  )
    return bad();
  const number = (v: unknown, fallback: number, min: number, max: number) => {
    if (v === undefined) return fallback;
    if (typeof v === "string" && /^(0|[1-9]\d{0,5})$/.test(v)) v = Number(v);
    if (typeof v !== "number" || !Number.isSafeInteger(v) || v < min || v > max)
      return bad();
    return v;
  };
  const q: AuditQuery = {
    offset: number(v.offset, 0, 0, 100000),
    limit: number(v.limit, 20, 1, 100),
  };
  for (const k of ["actorUserId", "companyId", "targetId"] as const)
    if (v[k] !== undefined) {
      if (
        typeof v[k] !== "string" ||
        !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v[k])
      )
        return bad();
      q[k] = v[k].toLowerCase();
    }
  for (const k of ["action", "targetType"] as const)
    if (v[k] !== undefined) {
      if (
        typeof v[k] !== "string" ||
        !(
          k === "action" ? /^[a-z][a-z0-9_.]{0,63}$/ : /^[a-z][a-z0-9_]{0,63}$/
        ).test(v[k])
      )
        return bad();
      q[k] = v[k];
    }
  if (v.actorRole !== undefined) {
    if (
      ![
        "INTERNAL_ADMIN",
        "SALES_STAFF",
        "CUSTOMER_ADMIN",
        "CUSTOMER_USER",
      ].includes(v.actorRole as string)
    )
      return bad();
    q.actorRole = v.actorRole as AuditQuery["actorRole"];
  }
  for (const k of ["from", "to"] as const)
    if (v[k] !== undefined) {
      if (
        typeof v[k] !== "string" ||
        v[k].length > 30 ||
        !Number.isFinite(Date.parse(v[k])) ||
        new Date(v[k]).toISOString() !== v[k]
      )
        return bad();
      q[k] = v[k];
    }
  if (q.from && q.to && q.from > q.to) return bad();
  return q;
}
export function createAuditQuery(repository: AuditQueryRepository) {
  return {
    async list(actor: AuthorizedActor, input: unknown) {
      requirePermission(actor, "audit.read");
      const q = checkedAuditQuery(input),
        page = await repository.list(actor, q);
      if (
        !page ||
        !Array.isArray(page.items) ||
        page.items.length > q.limit ||
        !Number.isSafeInteger(page.total) ||
        page.total < 0 ||
        (page.items.length && q.offset + page.items.length > page.total) ||
        new Set(page.items.map((r) => r.id)).size !== page.items.length
      )
        throw new AuditQueryError("unavailable");
      try {
        return {
          items: page.items.map(checkedAudit),
          total: page.total,
          offset: q.offset,
          limit: q.limit,
        };
      } catch {
        throw new AuditQueryError("unavailable");
      }
    },
  };
}
export type AuditQueryService = ReturnType<typeof createAuditQuery>;
