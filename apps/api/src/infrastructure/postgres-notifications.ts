import type { Pool } from "pg";
import type { NotificationRepository } from "../repositories/notifications.js";
import {
  NotificationError,
  checkedNotification,
  sameNotificationContent,
} from "../services/notifications.js";

export function createPostgresNotifications(
  pool: Pick<Pool, "query">,
): NotificationRepository {
  return {
    async appendOnce(input) {
      const record = checkedNotification(input);
      try {
        // Preserve pre-existing application notices from the original durable decision effect.
        if (
          ["application.approved", "application.rejected"].includes(record.type)
        ) {
          const legacy = await pool.query(
            "SELECT id FROM notifications WHERE user_id=$1 AND type=$2 AND target_type=$3 AND target_id=$4 LIMIT 1",
            [record.userId, record.type, record.targetType, record.targetId],
          );
          if (legacy.rows.length) return;
        }
        await pool.query(
          "INSERT INTO notifications(id,user_id,type,title,message,target_type,target_id,created_at,read_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,NULL) ON CONFLICT(id) DO NOTHING",
          [
            record.id,
            record.userId,
            record.type,
            record.title,
            record.message,
            record.targetType,
            record.targetId,
            record.createdAt,
          ],
        );
        const existing = (
          await pool.query(
            'SELECT id,user_id AS "userId",type,title,message,target_type AS "targetType",target_id AS "targetId" FROM notifications WHERE id=$1',
            [record.id],
          )
        ).rows[0];
        if (!existing || !sameNotificationContent(existing, record))
          throw Error();
        return;
      } catch {
        throw new NotificationError("storage_failed");
      }
    },
    async append(input) {
      const record = checkedNotification(input);
      try {
        await pool.query(
          "INSERT INTO notifications(id,user_id,type,title,message,target_type,target_id,created_at,read_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [
            record.id,
            record.userId,
            record.type,
            record.title,
            record.message,
            record.targetType,
            record.targetId,
            record.createdAt,
            record.readAt,
          ],
        );
        return checkedNotification(record);
      } catch {
        throw new NotificationError("storage_failed");
      }
    },
  };
}
