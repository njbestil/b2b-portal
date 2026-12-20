import type {
  InboxActor,
  InboxItem,
  InboxQuery,
  NotificationInboxRepository,
} from "../repositories/notification-inbox.js";
import { requirePermission, type AuthorizedActor } from "./authorization.js";
import { checkedStoredNotification } from "./notifications.js";
export class InboxError extends Error {
  constructor(readonly code: "invalid_input" | "not_found" | "unavailable") {
    super("Notifications are unavailable.");
  }
}
export function inboxId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value)
  )
    throw new InboxError("invalid_input");
  return value.toLowerCase();
}
export function inboxQuery(value: unknown): InboxQuery {
  const bad = (): never => {
    throw new InboxError("invalid_input");
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return bad();
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some((k) => !["offset", "limit", "state"].includes(k)))
    return bad();
  const integer = (x: unknown, fallback: number, min: number, max: number) => {
    if (x === undefined) return fallback;
    if (typeof x === "string" && /^(0|[1-9]\d{0,5})$/.test(x)) x = Number(x);
    if (typeof x !== "number" || !Number.isSafeInteger(x) || x < min || x > max)
      return bad();
    return x;
  };
  if (
    v.state !== undefined &&
    !["all", "read", "unread"].includes(v.state as string)
  )
    return bad();
  return {
    offset: integer(v.offset, 0, 0, 100000),
    limit: integer(v.limit, 20, 1, 100),
    state: (v.state ?? "all") as InboxQuery["state"],
  };
}
function project(item: InboxItem, actor: InboxActor) {
  const { destination, ...raw } = item,
    row = checkedStoredNotification(raw);
  if (row.userId !== actor.userId) throw new InboxError("unavailable");
  let href: string | null = null,
    targetLabel: string | null = null;
  if (destination) {
    const company = inboxId(destination.companyId),
      target = row.targetId;
    if (
      target &&
      row.targetType === "order" &&
      destination.orderStatus !== "DRAFT"
    ) {
      if (
        actor.role === "INTERNAL_ADMIN" &&
        actor.companyId === null &&
        destination.orderStatus
      )
        href = `/orders?companyId=${company}&orderId=${target}`;
      else if (actor.role === "SALES_STAFF")
        href = `/customers/${company}/orders/${target}`;
      else if (
        company === actor.companyId &&
        ["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(actor.role)
      )
        href =
          row.type === "order.confirmation_requested"
            ? `/orders/confirmations/${target}`
            : `/orders/history/${target}`;
      if (href) targetLabel = "View order";
    } else if (
      company === actor.companyId &&
      ["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(actor.role)
    ) {
      href = "/company";
      targetLabel = "View company account";
    }
  }
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    message: row.message,
    createdAt: row.createdAt,
    readAt: row.readAt,
    href,
    targetLabel,
  };
}
export function createNotificationInbox(
  repository: NotificationInboxRepository,
) {
  return {
    async list(actor: AuthorizedActor, input: unknown) {
      requirePermission(actor, "notifications.manage");
      const q = inboxQuery(input),
        p = await repository.list(actor, q);
      if (
        !Array.isArray(p.items) ||
        p.items.length > q.limit ||
        !Number.isSafeInteger(p.total) ||
        p.total < 0 ||
        !Number.isSafeInteger(p.unread) ||
        p.unread < 0 ||
        (p.items.length > 0 && q.offset + p.items.length > p.total) ||
        new Set(p.items.map((r) => r.id)).size !== p.items.length
      )
        throw new InboxError("unavailable");
      return {
        items: p.items.map((r) => project(r, actor)),
        total: p.total,
        unread: p.unread,
        offset: q.offset,
        limit: q.limit,
      };
    },
    async mark(actor: AuthorizedActor, id: unknown, input: unknown) {
      requirePermission(actor, "notifications.manage");
      if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).length !== 1 ||
        !("read" in input) ||
        typeof input.read !== "boolean"
      )
        throw new InboxError("invalid_input");
      await repository.mark(actor, inboxId(id), input.read);
      return { updated: true };
    },
    async markAll(actor: AuthorizedActor, input: unknown) {
      requirePermission(actor, "notifications.manage");
      if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).length
      )
        throw new InboxError("invalid_input");
      await repository.mark(actor, null, true);
      return { updated: true };
    },
  };
}
export type NotificationInboxService = ReturnType<
  typeof createNotificationInbox
>;
