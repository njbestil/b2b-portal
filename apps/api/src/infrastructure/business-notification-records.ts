import type {
  NotificationSourceRecord,
  NotificationCursor,
} from "../repositories/business-notifications.js";
import type { ApplicationDecision } from "../repositories/application-reviews.js";
import type { StoredConfirmation } from "../repositories/confirmation-requests.js";
import type { OrderSnapshot } from "../repositories/order-snapshots.js";
import { checkedDecision } from "./application-review-state.js";
import { checkedConfirmation } from "../services/confirmation-record.js";
import { checkedOrderSnapshot } from "../services/order-snapshot.js";
export function notificationApplication(
  input: ApplicationDecision,
): NotificationSourceRecord {
  const d = checkedDecision(input),
    a = d.application;
  if (!["APPROVED", "REJECTED"].includes(a.status))
    throw Error("Application decision unavailable.");
  return {
    kind: "application",
    id: a.companyId,
    companyId: a.companyId,
    userId: a.administratorUserId,
    status: a.status as "APPROVED" | "REJECTED",
    at: d.decidedAt,
  };
}
export function notificationConfirmation(
  input: StoredConfirmation,
  creatorId: string,
): NotificationSourceRecord {
  const c = checkedConfirmation(input);
  return {
    kind: "confirmation",
    id: c.id,
    companyId: c.companyId,
    orderId: c.orderId,
    creatorId,
    contactId: c.customerUserId,
    status: c.status,
    at: c.createdAt,
    decidedAt: c.status === "PENDING" ? null : c.decidedAt,
  };
}
export function notificationSnapshot(input: unknown): OrderSnapshot | null {
  return input === null || input === undefined
    ? null
    : checkedOrderSnapshot(input as OrderSnapshot);
}
export function nextNotificationCursor(
  cursor: NotificationCursor,
  ids: string[],
): NotificationCursor | null {
  if (ids.length === 50) return { kind: cursor.kind, after: ids.at(-1)! };
  return cursor.kind === 4
    ? null
    : { kind: (cursor.kind + 1) as NotificationCursor["kind"], after: null };
}
