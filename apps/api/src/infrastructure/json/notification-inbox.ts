import type {
  NotificationInboxRepository,
  InboxActor,
} from "../../repositories/notification-inbox.js";
import {
  inboxQuery,
  inboxId,
  InboxError,
} from "../../services/notification-inbox.js";
import { SessionError } from "../../services/session-state.js";
import { inboxActor } from "../notification-inbox-state.js";
import type { JsonSecurityCoordinator } from "./security.js";
import { readJsonSecurityAccount } from "./security-account.js";
import { createJsonSessionFile } from "./session-file.js";
import { createJsonSalesAssignmentFile } from "./sales-assignment-file.js";
import type { createJsonNotifications } from "./notifications.js";
export function createJsonNotificationInbox(
  security: JsonSecurityCoordinator,
  writer: ReturnType<typeof createJsonNotifications>,
  now = Date.now,
): NotificationInboxRepository {
  async function run<T>(
    actor: InboxActor,
    work: (check: () => void) => Promise<T>,
  ) {
    try {
      return await security.run(async () => {
        const account = await readJsonSecurityAccount(security, actor.userId),
          sessions = await createJsonSessionFile(security.directory).read();
        const check = () =>
          inboxActor(
            actor,
            account,
            sessions.find((s) => s.id === actor.sessionId) ?? null,
            now(),
          );
        check();
        return work(check);
      });
    } catch (e) {
      if (e instanceof SessionError || e instanceof InboxError) throw e;
      throw new InboxError("unavailable");
    }
  }
  return {
    async list(actor, input) {
      const q = inboxQuery(input);
      return run(actor, async (check) =>
        writer.inbox(async (rows) => {
          check();
          const own = rows.filter((r) => r.userId === actor.userId),
            matching = own
              .filter(
                (r) =>
                  q.state === "all" ||
                  (q.state === "read") === (r.readAt !== null),
              )
              .sort(
                (a, b) =>
                  b.createdAt.localeCompare(a.createdAt) ||
                  a.id.localeCompare(b.id),
              );
          const items = matching.slice(q.offset, q.offset + q.limit);
          const orders = await security.store.read("orders"),
            users = await security.store.read("users"),
            companies = await security.store.read("companies");
          const assignments =
            actor.role === "SALES_STAFF"
              ? (await createJsonSalesAssignmentFile(security).read()).rows
              : [];
          const destination = (r: (typeof own)[number]) => {
            const order =
              r.targetType === "order"
                ? orders.find((o) => o.id === r.targetId)
                : null;
            const targetUser =
              r.targetType === "user"
                ? users.find((u) => u.id === r.targetId)
                : null;
            const companyId =
              order?.companyId ??
              targetUser?.companyId ??
              (r.targetType === "company" ? r.targetId : null);
            if (
              !companyId ||
              !companies.some(
                (c) => c.id === companyId && c.status === "ACTIVE",
              )
            )
              return null;
            if (
              actor.companyId === companyId &&
              ["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(actor.role)
            )
              return {
                companyId,
                ...(order ? { orderStatus: order.status } : {}),
              };
            if (
              order &&
              actor.role === "INTERNAL_ADMIN" &&
              actor.companyId === null
            )
              return { companyId, orderStatus: order.status };
            const primary = assignments.filter(
              (a) => a.companyId === companyId && a.active && a.isPrimary,
            );
            if (
              order &&
              actor.role === "SALES_STAFF" &&
              primary.length === 1 &&
              primary[0]!.salesStaffUserId === actor.userId &&
              primary[0]!.endedAt === null &&
              Date.parse(primary[0]!.createdAt) <= now()
            )
              return { companyId, orderStatus: order.status };
            return null;
          };
          const result = {
            items: items.map((r) => ({ ...r, destination: destination(r) })),
            total: matching.length,
            unread: own.filter((r) => r.readAt === null).length,
          };
          check();
          return result;
        }),
      );
    },
    async mark(actor, input, read) {
      const id = input === null ? null : inboxId(input);
      return run(actor, async (check) =>
        writer.inbox(async (rows, publish) => {
          check();
          if (id && !rows.some((r) => r.id === id && r.userId === actor.userId))
            throw new InboxError("not_found");
          const at = new Date(now()).toISOString();
          let changed = false;
          const next = rows.map((r) => {
            if (
              r.userId !== actor.userId ||
              (id !== null && r.id !== id) ||
              (r.readAt !== null) === read
            )
              return r;
            changed = true;
            return {
              ...r,
              readAt: read ? (at < r.createdAt ? r.createdAt : at) : null,
            };
          });
          if (changed) await publish(next, check);
          else check();
        }),
      );
    },
  };
}
