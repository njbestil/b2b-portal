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
export type NoticeState = "all" | "read" | "unread";
export interface Notice {
  id: string;
  type: string;
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  href: string | null;
  targetLabel: string | null;
}
const uuid = "[a-f\\d]{8}(?:-[a-f\\d]{4}){3}-[a-f\\d]{12}";
const destination = new RegExp(
  `^(?:/company|/orders[?]companyId=${uuid}&orderId=${uuid}|/orders/(?:confirmations|history)/${uuid}|/customers/${uuid}/orders/${uuid})$`,
);
export function notice(value: unknown): Notice {
  if (
    !object(value) ||
    !entityId(value.id) ||
    !safeText(value.type, 64) ||
    !/^[a-z][a-z0-9_.]{0,63}$/.test(value.type) ||
    !safeText(value.title, 200) ||
    !safeText(value.message, 2000) ||
    !timestamp(value.createdAt) ||
    !(
      value.readAt === null ||
      (timestamp(value.readAt) && value.readAt >= value.createdAt)
    ) ||
    !(
      value.href === null ||
      (typeof value.href === "string" && destination.test(value.href))
    ) ||
    (value.href === null
      ? value.targetLabel !== null
      : !["View order", "View company account"].includes(
          value.targetLabel as string,
        ))
  )
    throw new RemoteError("unavailable");
  return {
    id: value.id,
    type: value.type,
    title: value.title,
    message: value.message,
    createdAt: value.createdAt as string,
    readAt: value.readAt as string | null,
    href: value.href as string | null,
    targetLabel: value.targetLabel as string | null,
  };
}
export class NotificationClient {
  private transport: ApiTransport;
  constructor(
    client: SessionClient,
    private user: SessionUser,
    transport?: ApiTransport,
  ) {
    this.transport =
      transport ?? createApiTransport((p, i) => client.request(p, i));
  }
  private normal() {
    if (
      this.user.mustChangePassword ||
      ![
        "CUSTOMER_ADMIN",
        "CUSTOMER_USER",
        "SALES_STAFF",
        "INTERNAL_ADMIN",
      ].includes(this.user.role)
    )
      throw new RemoteError("forbidden");
  }
  async list(state: NoticeState, offset: number, signal: AbortSignal) {
    this.normal();
    if (
      !["all", "read", "unread"].includes(state) ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > 100000
    )
      throw new RemoteError("invalid");
    const v = await this.transport(
      {
        path: `/api/v1/notifications?state=${state}&offset=${offset}&limit=20`,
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
      !Number.isSafeInteger(v.unread) ||
      (v.unread as number) < 0 ||
      (v.items.length > 0 && offset + v.items.length > (v.total as number))
    )
      throw new RemoteError("unavailable");
    const items = v.items.map(notice);
    if (new Set(items.map((r) => r.id)).size !== items.length)
      throw new RemoteError("unavailable");
    return { items, total: v.total as number, unread: v.unread as number };
  }
  async mark(id: string | null, read: boolean, signal: AbortSignal) {
    this.normal();
    if (
      (id !== null && !entityId(id)) ||
      typeof read !== "boolean" ||
      (id === null && !read)
    )
      throw new RemoteError("invalid");
    const v = await this.transport(
      id === null
        ? { path: "/api/v1/notifications/read-all", method: "POST", body: {} }
        : {
            path: `/api/v1/notifications/${id}`,
            method: "PATCH",
            body: { read },
          },
      signal,
    );
    if (!object(v) || v.updated !== true) throw new RemoteError("unavailable");
  }
}
