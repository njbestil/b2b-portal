import type {
  BusinessNotificationSource,
  NotificationSourceRecord,
} from "../../repositories/business-notifications.js";
import type { NotificationRepository } from "../../repositories/notifications.js";
import type { ApplicationDecision } from "../../repositories/application-reviews.js";
import type { JsonSecurityCoordinator } from "./security.js";
import { parseCollection } from "./schema.js";
import { cancellationFile } from "./cancellation-publication.js";
import { checkedCancellationLedger } from "./cancellation-ledger.js";
import { createJsonSalesAssignmentFile } from "./sales-assignment-file.js";
import { checkedAudit } from "../../services/audit.js";
import {
  notificationCursor,
  referencedNotificationUsers,
} from "../../services/business-notifications.js";
import {
  notificationApplication,
  notificationConfirmation,
  notificationSnapshot,
  nextNotificationCursor,
} from "../business-notification-records.js";
import { NotificationError } from "../../services/notifications.js";
export function createJsonBusinessNotifications(
  security: JsonSecurityCoordinator,
  notifications: NotificationRepository,
  now = Date.now,
): BusinessNotificationSource {
  return {
    async runPage(input, work) {
      const cursor = notificationCursor(input);
      try {
        return await security.run(async () => {
          const array = async (name: string): Promise<unknown[]> => {
            const text = await cancellationFile(security.directory, name);
            if (text === null) return [];
            const value: unknown = JSON.parse(text);
            if (!Array.isArray(value)) throw Error();
            return value;
          };
          const companies = parseCollection(
              "companies",
              await array("companies.json"),
            ),
            users = parseCollection("users", await array("users.json")),
            orders = parseCollection("orders", await array("orders.json"));
          let records: NotificationSourceRecord[] = [];
          if (cursor.kind === 0)
            records = (await array("application_reviews.json")).map((r) =>
              notificationApplication(r as ApplicationDecision),
            );
          else if (cursor.kind === 1) {
            const seen = new Set<string>();
            for (const a of (await array("audit_logs.json"))
              .map((r) => checkedAudit(r as Parameters<typeof checkedAudit>[0]))
              .sort(
                (a, b) =>
                  a.createdAt.localeCompare(b.createdAt) ||
                  a.id.localeCompare(b.id),
              ))
              if (
                a.action === "user.created" &&
                a.targetType === "user" &&
                a.targetId &&
                a.companyId &&
                a.actorUserId &&
                a.actorRole === "CUSTOMER_ADMIN" &&
                !seen.has(a.targetId)
              ) {
                seen.add(a.targetId);
                records.push({
                  kind: "user",
                  id: a.targetId,
                  companyId: a.companyId,
                  userId: a.targetId,
                  actorId: a.actorUserId,
                  at: a.createdAt,
                });
              }
          } else if (cursor.kind === 2)
            records = orders
              .filter((o) => o.confirmation)
              .map((o) => {
                if (
                  o.confirmation!.orderId !== o.id ||
                  o.confirmation!.companyId !== o.companyId
                )
                  throw Error();
                return notificationConfirmation(
                  o.confirmation!,
                  o.ownership?.at(-1)?.owner ?? o.createdByUserId,
                );
              });
          else if (cursor.kind === 3)
            records = orders
              .filter((o) => o.submittedSnapshot)
              .map((o) => ({
                kind: "order",
                id: o.id,
                companyId: o.companyId,
                creatorId: o.createdByUserId,
                status: o.status,
                integrationStatus: o.integrationStatus,
                at: o.createdAt,
                erpReference: o.erpOrderReference ?? null,
                snapshot: notificationSnapshot(o.submittedSnapshot),
              }));
          else
            records = checkedCancellationLedger(
              await array("order_cancellations.json"),
            ).map((c) => {
              const o = orders.find(
                (o) => o.id === c.orderId && o.companyId === c.companyId,
              );
              if (!o) throw Error();
              return {
                kind: "cancellation",
                id: c.id,
                companyId: c.companyId,
                orderId: c.orderId,
                requesterId: c.userId,
                status: c.status,
                at: c.createdAt,
                decidedAt: c.decidedAt,
                creatorId: o.createdByUserId,
                snapshot: notificationSnapshot(o.submittedSnapshot),
              };
            });
          if (new Set(records.map((r) => r.id)).size !== records.length)
            throw Error();
          records = records
            .filter((r) => cursor.after === null || r.id > cursor.after)
            .sort((a, b) => a.id.localeCompare(b.id))
            .slice(0, 50);
          const { rows: assignments } =
            await createJsonSalesAssignmentFile(security).read();
          const contexts = records.map((record) => {
            const company = companies.find((c) => c.id === record.companyId),
              ids = referencedNotificationUsers(record),
              primary = assignments.filter(
                (a) =>
                  a.companyId === record.companyId &&
                  a.active &&
                  a.isPrimary &&
                  a.endedAt === null &&
                  Date.parse(a.createdAt) <= now(),
              );
            return {
              record,
              company: company
                ? { id: company.id, status: company.status }
                : null,
              users: users
                .filter((u) => ids.includes(u.id))
                .map(({ id, companyId, role, status }) => ({
                  id,
                  companyId,
                  role,
                  status,
                })),
              primarySalesId:
                primary.length === 1 ? primary[0]!.salesStaffUserId : null,
            };
          });
          await work(contexts, notifications);
          return nextNotificationCursor(
            cursor,
            records.map((r) => r.id),
          );
        });
      } catch {
        throw new NotificationError("storage_failed");
      }
    },
  };
}
