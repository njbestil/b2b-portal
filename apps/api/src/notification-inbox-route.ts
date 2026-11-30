import { Router, json, type RequestHandler } from "express";
import type { SessionService } from "./services/sessions.js";
import {
  InboxError,
  type NotificationInboxService,
} from "./services/notification-inbox.js";
import { SessionError } from "./services/session-state.js";
import { AuthorizationError } from "./services/authorization.js";
import {
  authorize,
  actorFor,
  authorizationHttpError,
} from "./authorization-middleware.js";
import { HttpError, sendSuccess } from "./http.js";
export function createNotificationInboxRouter(
  sessions?: SessionService,
  service?: NotificationInboxService,
) {
  const router = Router(),
    path = "/api/v1/notifications";
  const handle: RequestHandler = async (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      if (!service) throw new InboxError("unavailable");
      if (req.method !== "GET" && Object.keys(req.query).length)
        throw new InboxError("invalid_input");
      const actor = actorFor(req);
      const result =
        req.method === "GET"
          ? await service.list(actor, req.query)
          : req.params.notificationId
            ? await service.mark(actor, req.params.notificationId, req.body)
            : await service.markAll(actor, req.body);
      sendSuccess(res, result);
    } catch (e) {
      next(
        e instanceof SessionError || e instanceof AuthorizationError
          ? authorizationHttpError(e)
          : e instanceof InboxError && e.code === "invalid_input"
            ? new HttpError(
                400,
                "INVALID_NOTIFICATION_REQUEST",
                "Check notification filters and read state.",
              )
            : e instanceof InboxError && e.code === "not_found"
              ? new HttpError(
                  404,
                  "NOTIFICATION_NOT_FOUND",
                  "Notification is unavailable.",
                )
              : new HttpError(
                  503,
                  "NOTIFICATIONS_UNAVAILABLE",
                  "Notifications are temporarily unavailable.",
                ),
      );
    }
  };
  const media: RequestHandler = (req, _res, next) =>
    req.is("application/json")
      ? next()
      : next(
          new HttpError(
            415,
            "UNSUPPORTED_MEDIA_TYPE",
            "A JSON body is required.",
          ),
        );
  router.get(path, authorize("notifications.manage", sessions), handle);
  router.post(
    `${path}/read-all`,
    authorize("notifications.manage", sessions),
    media,
    json({ limit: "1kb", strict: true, inflate: false }),
    handle,
  );
  router.patch(
    `${path}/:notificationId`,
    authorize("notifications.manage", sessions),
    media,
    json({ limit: "1kb", strict: true, inflate: false }),
    handle,
  );
  return router;
}
