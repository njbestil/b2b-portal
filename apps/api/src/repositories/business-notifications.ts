import type { NotificationRepository } from "./notifications.js";
import type { OrderSnapshot } from "./order-snapshots.js";
export type NotificationCursor = {
  kind: 0 | 1 | 2 | 3 | 4;
  after: string | null;
};
export interface NotificationUser {
  id: string;
  companyId: string | null;
  role: string;
  status: string;
}
export type NotificationSourceRecord =
  | {
      kind: "application";
      id: string;
      companyId: string;
      userId: string;
      status: "APPROVED" | "REJECTED";
      at: string;
    }
  | {
      kind: "user";
      id: string;
      companyId: string;
      userId: string;
      actorId: string;
      at: string;
    }
  | {
      kind: "confirmation";
      id: string;
      companyId: string;
      orderId: string;
      creatorId: string;
      contactId: string;
      status: "PENDING" | "CONFIRMED" | "REJECTED";
      at: string;
      decidedAt: string | null;
    }
  | {
      kind: "order";
      id: string;
      companyId: string;
      creatorId: string;
      status: string;
      integrationStatus: string;
      at: string;
      erpReference: string | null;
      snapshot: OrderSnapshot | null;
    }
  | {
      kind: "cancellation";
      id: string;
      companyId: string;
      orderId: string;
      requesterId: string;
      status: "PENDING" | "APPROVED" | "REJECTED";
      at: string;
      decidedAt: string | null;
      creatorId: string;
      snapshot: OrderSnapshot | null;
    };
export interface NotificationContext {
  record: NotificationSourceRecord;
  company: { id: string; status: string } | null;
  users: NotificationUser[];
  primarySalesId: string | null;
}
/** Callback executes inside current-state provider boundary. Batches contain at most 50 sources. */
export interface BusinessNotificationSource {
  runPage(
    cursor: NotificationCursor,
    work: (
      contexts: NotificationContext[],
      sink: NotificationRepository,
    ) => Promise<void>,
  ): Promise<NotificationCursor | null>;
}
