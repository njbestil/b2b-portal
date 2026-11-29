import type { Logger } from "../logging.js";
import type { NotificationCursor } from "../repositories/business-notifications.js";
import type { BusinessNotifications } from "../services/business-notifications.js";
/** One bounded page at a time; a failed page retains its cursor for idempotent replay. */
export function createBusinessNotificationPump(
  service: BusinessNotifications,
  logger: Logger,
  { intervalMs = 5000, pagePauseMs = 100 } = {},
) {
  let cursor: NotificationCursor = { kind: 0, after: null },
    timer: ReturnType<typeof setTimeout> | undefined,
    running: Promise<void> | undefined,
    stopped = true;
  const tick = async () => {
    let delay = intervalMs;
    try {
      const next = await service.page(cursor);
      cursor = next ?? { kind: 0, after: null };
      if (next) delay = pagePauseMs;
    } catch {
      logger("error", {
        event: "business_notifications.delivery_failed",
        reason: "storage_unavailable",
      });
    }
    if (!stopped) {
      timer = setTimeout(() => {
        running = tick();
      }, delay);
      timer.unref();
    }
  };
  return {
    start() {
      if (!stopped) return;
      stopped = false;
      running = tick();
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
