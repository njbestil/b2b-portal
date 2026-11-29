import type { StoredNotification } from "./notifications.js";
export interface InboxActor {
  userId: string;
  sessionId: string;
  role: string;
  companyId: string | null;
  accessExpiresAt: string;
}
export interface InboxQuery {
  offset: number;
  limit: number;
  state: "all" | "read" | "unread";
}
export interface InboxItem extends StoredNotification {
  /** A current, eligible destination context. This is never record authority. */
  destination: { companyId: string; orderStatus?: string } | null;
}
/** Self-scoped capability, separate from trusted notification creation. */
export interface NotificationInboxRepository {
  list(
    actor: InboxActor,
    query: InboxQuery,
  ): Promise<{ items: InboxItem[]; total: number; unread: number }>;
  mark(actor: InboxActor, id: string | null, read: boolean): Promise<void>;
}
