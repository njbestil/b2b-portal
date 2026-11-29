import type { SessionClient, SessionUser } from "../authentication/session";
import {
  createApiTransport,
  object,
  entityId,
  safeText,
  timestamp,
  RemoteError,
  type ApiTransport,
} from "../../shared/remote";
export const auditRoles = [
  "INTERNAL_ADMIN",
  "SALES_STAFF",
  "CUSTOMER_ADMIN",
  "CUSTOMER_USER",
] as const;
export interface AuditEntry {
  id: string;
  companyId: string | null;
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  createdAt: string;
  metadata: Record<string, string | string[]>;
}
export type AuditFilters = {
  actorUserId: string;
  companyId: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  from: string;
  to: string;
};
export const emptyAuditFilters: AuditFilters = {
  actorUserId: "",
  companyId: "",
  actorRole: "",
  action: "",
  targetType: "",
  targetId: "",
  from: "",
  to: "",
};
export function auditQuery(filters: AuditFilters, offset: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
    throw new RemoteError("invalid");
  const q = new URLSearchParams({ offset: String(offset), limit: "20" });
  for (const [key, value] of Object.entries(filters)) {
    if (!value) continue;
    if (
      ["actorUserId", "companyId", "targetId"].includes(key)
        ? !entityId(value)
        : key === "actorRole"
          ? !(auditRoles as readonly string[]).includes(value)
          : ["from", "to"].includes(key)
            ? !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
              !Number.isFinite(Date.parse(value))
            : !(
                key === "action"
                  ? /^[a-z][a-z0-9_.]{0,63}$/
                  : /^[a-z][a-z0-9_]{0,63}$/
              ).test(value)
    )
      throw new RemoteError("invalid");
    q.set(
      key,
      ["from", "to"].includes(key)
        ? `${value}T${key === "from" ? "00:00:00.000" : "23:59:59.999"}Z`
        : value,
    );
  }
  if (filters.from && filters.to && filters.from > filters.to)
    throw new RemoteError("invalid");
  return q.toString();
}
export function auditEntry(v: unknown): AuditEntry {
  const bad = (): never => {
    throw new RemoteError("unavailable");
  };
  if (
    !object(v) ||
    !entityId(v.id) ||
    !timestamp(v.createdAt) ||
    !safeText(v.action, 64) ||
    !/^[a-z][a-z0-9_.]{0,63}$/.test(v.action) ||
    !safeText(v.targetType, 64) ||
    !/^[a-z][a-z0-9_]{0,63}$/.test(v.targetType) ||
    ![v.companyId, v.actorUserId, v.targetId].every(
      (x) => x === null || entityId(x),
    ) ||
    !(
      v.actorRole === null ||
      (auditRoles as readonly unknown[]).includes(v.actorRole)
    ) ||
    (v.actorRole === null) !== (v.actorUserId === null) ||
    !object(v.metadata)
  )
    return bad();
  const metadata: AuditEntry["metadata"] = {};
  for (const [k, x] of Object.entries(v.metadata)) {
    if (["requestId", "transactionId", "orderId"].includes(k) && entityId(x))
      metadata[k] = x;
    else if (
      k === "outcome" &&
      ["success", "failure", "denied"].includes(x as string)
    )
      metadata[k] = x as string;
    else if (
      k === "reasonCode" &&
      typeof x === "string" &&
      /^[A-Z][A-Z0-9_]{0,63}$/.test(x)
    )
      metadata[k] = x;
    else if (
      k === "changedFields" &&
      Array.isArray(x) &&
      x.length <= 20 &&
      x.every((f) =>
        [
          "status",
          "role",
          "companyId",
          "salesStaffUserId",
          "deliveryAddressId",
          "isDefault",
          "active",
        ].includes(f),
      )
    )
      metadata[k] = [...x];
    else return bad();
  }
  return {
    id: v.id,
    companyId: v.companyId as string | null,
    actorUserId: v.actorUserId as string | null,
    actorRole: v.actorRole as string | null,
    action: v.action,
    targetType: v.targetType,
    targetId: v.targetId as string | null,
    createdAt: v.createdAt as string,
    metadata,
  };
}
export class AuditClient {
  private transport: ApiTransport;
  constructor(
    client: SessionClient,
    private user: SessionUser,
    transport?: ApiTransport,
  ) {
    this.transport =
      transport ?? createApiTransport((p, i) => client.request(p, i));
  }
  async list(filters: AuditFilters, offset: number, signal: AbortSignal) {
    if (
      this.user.role !== "INTERNAL_ADMIN" ||
      this.user.companyId !== null ||
      this.user.mustChangePassword
    )
      throw new RemoteError("forbidden");
    const v = await this.transport(
      {
        path: `/api/v1/admin/audit-logs?${auditQuery(filters, offset)}`,
        method: "GET",
      },
      signal,
    );
    if (
      !object(v) ||
      !Array.isArray(v.items) ||
      v.items.length > 20 ||
      v.offset !== offset ||
      v.limit !== 20 ||
      !Number.isSafeInteger(v.total) ||
      (v.total as number) < 0 ||
      (v.items.length && offset + v.items.length > (v.total as number))
    )
      throw new RemoteError("unavailable");
    const items = v.items.map(auditEntry);
    if (new Set(items.map((r) => r.id)).size !== items.length)
      throw new RemoteError("unavailable");
    return { items, total: v.total as number };
  }
}
