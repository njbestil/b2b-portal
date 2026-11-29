import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createBusinessNotifications } from "../../dist/services/business-notifications.js";
import { notificationEventId } from "../../dist/infrastructure/notification-event-id.js";
import { createJsonNotifications } from "../../dist/infrastructure/json/notifications.js";
import { createPostgresNotifications } from "../../dist/infrastructure/postgres-notifications.js";
import { createJsonBusinessNotifications } from "../../dist/infrastructure/json/business-notifications.js";
import { createPostgresBusinessNotifications } from "../../dist/infrastructure/postgres-business-notifications.js";
export function notificationDelivery(f, provider) {
  const sink =
      provider === "json"
        ? createJsonNotifications(f.directory)
        : createPostgresNotifications(f.pool),
    source =
      provider === "json"
        ? createJsonBusinessNotifications(f.security, sink, f.now)
        : createPostgresBusinessNotifications(f.pool, f.now);
  const make = (port = source) =>
    createBusinessNotifications(port, notificationEventId, f.now);
  async function drain(service = make()) {
    let cursor = { kind: 0, after: null },
      pages = 0;
    do {
      cursor = await service.page(cursor);
      if (++pages > 100) throw Error("Test cursor did not finish");
    } while (cursor);
    return pages;
  }
  const records = async () => {
    if (provider === "postgresql")
      return (
        await f.pool.query(
          'SELECT id,user_id AS "userId",type,title,message,target_type AS "targetType",target_id AS "targetId",created_at AS "createdAt",read_at AS "readAt" FROM notifications ORDER BY id',
        )
      ).rows;
    try {
      return JSON.parse(
        await readFile(join(f.directory, "notifications.json"), "utf8"),
      );
    } catch (e) {
      if (e.code === "ENOENT") return [];
      throw e;
    }
  };
  return { sink, source, make, drain, records };
}
