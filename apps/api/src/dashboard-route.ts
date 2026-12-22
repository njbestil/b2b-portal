import { Router } from "express";
import {
  authorize,
  actorFor,
  authorizationHttpError,
} from "./authorization-middleware.js";
import type { SessionService } from "./services/sessions.js";
import type { Dashboard } from "./services/dashboard.js";
import { DashboardError } from "./services/dashboard.js";
import { SessionError } from "./services/session-state.js";
import { AuthorizationError } from "./services/authorization.js";
import { HttpError, sendSuccess } from "./http.js";
import { historyStatuses } from "./services/order-history-filters.js";
function activityFilter(query: Record<string, unknown>) {
  const { from, to, status, offset, limit } = query;
  const validDay = (v: unknown): v is string =>
    typeof v === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString().slice(0, 10) === v;
  if (
    Object.keys(query).some(
      (key) => !["from", "to", "status", "offset", "limit"].includes(key),
    ) ||
    (limit !== undefined &&
      (typeof limit !== "string" || !["5", "10", "20"].includes(limit))) ||
    !validDay(from) ||
    !validDay(to) ||
    from > to ||
    Date.parse(to) - Date.parse(from) > 89 * 86400000 ||
    (status !== undefined &&
      (typeof status !== "string" ||
        !historyStatuses.some((s) => s === status))) ||
    (offset !== undefined &&
      (typeof offset !== "string" || !/^\d{1,6}$/.test(offset)))
  )
    throw new DashboardError("invalid_input");
  return {
    from,
    to,
    status: status ?? null,
    offset: Number(offset ?? 0),
    limit: Number(limit ?? 6),
  };
}
export function createDashboardRouter(
  sessions?: SessionService,
  dashboard?: Dashboard,
) {
  const router = Router();
  router.get(
    ["/api/v1/dashboard", "/api/v1/dashboard/orders"],
    authorize("profile.read", sessions),
    async (req, res, next) => {
      try {
        const filter = req.path.endsWith("/orders")
          ? activityFilter(req.query)
          : undefined;
        if (!filter && Object.keys(req.query).length)
          throw new DashboardError("invalid_input");
        if (!dashboard) throw new DashboardError();
        sendSuccess(res, await dashboard(actorFor(req), filter));
      } catch (e) {
        next(
          e instanceof SessionError || e instanceof AuthorizationError
            ? authorizationHttpError(e)
            : new HttpError(
                e instanceof DashboardError && e.code === "invalid_input"
                  ? 400
                  : 503,
                "DASHBOARD_UNAVAILABLE",
                "Dashboard could not be confirmed.",
              ),
        );
      }
    },
  );
  return router;
}
