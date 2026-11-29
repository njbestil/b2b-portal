import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import type {
  NotificationRecord,
  NotificationRepository,
} from "../../repositories/notifications.js";
import {
  NotificationError,
  checkedNotification,
  checkedStoredNotification,
  sameNotificationContent,
  type StoredNotification,
} from "../../services/notifications.js";
import { JsonFileStore } from "./store.js";

/** One instance/process per trusted directory. No public/customer read surface. */
export function createJsonNotifications(
  directory: string,
): NotificationRepository {
  const root = resolve(directory),
    path = join(root, "notifications.json"),
    store = new JsonFileStore(root);
  let queue = Promise.resolve();
  async function read(): Promise<StoredNotification[]> {
    try {
      const stat = await lstat(path);
      if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        stat.size > 10 * 1024 * 1024
      )
        throw new Error();
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT")
        return [];
      throw error;
    }
    const input: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(await readFile(path)),
    );
    if (!Array.isArray(input)) throw new Error();
    const rows = Array.from(input, (row: NotificationRecord) =>
      checkedStoredNotification(row),
    );
    if (new Set(rows.map((row) => row.id)).size !== rows.length)
      throw new Error();
    return rows;
  }
  async function append(input: NotificationRecord, once = false) {
    const record = checkedNotification(input);
    const result = queue.then(async () => {
      const temporary = join(root, `.notifications.${randomUUID()}.tmp`);
      try {
        if (
          !(await store.read("users")).some((user) => user.id === record.userId)
        )
          throw new Error();
        const rows = await read();
        if (once) {
          const prior = rows.find((row) => row.id === record.id);
          if (prior) {
            if (!sameNotificationContent(prior, record)) throw Error();
            return record;
          }
          if (
            ["application.approved", "application.rejected"].includes(
              record.type,
            ) &&
            rows.some(
              (r) =>
                r.userId === record.userId &&
                r.type === record.type &&
                r.targetId === record.targetId &&
                r.targetType === record.targetType,
            )
          )
            return record;
        }
        if (rows.some((row) => row.id === record.id)) throw new Error();
        rows.push(record);
        const content = JSON.stringify(rows, null, 2) + "\n";
        if (Buffer.byteLength(content) > 10 * 1024 * 1024) throw Error();
        await mkdir(root, { recursive: true });
        const handle = await open(temporary, "wx", 0o600);
        try {
          await handle.writeFile(content, "utf8");
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temporary, path);
        return checkedNotification(record);
      } catch {
        throw new NotificationError("storage_failed");
      } finally {
        await unlink(temporary).catch(() => {});
      }
    });
    queue = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  return {
    append: (input) => append(input),
    appendOnce: async (input) => {
      await append(input, true);
    },
  };
}
