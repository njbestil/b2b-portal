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
export function createDashboardRouter(
  sessions?: SessionService,
  dashboard?: Dashboard,
) {
  const router = Router();
  router.get(
    "/api/v1/dashboard",
    authorize("profile.read", sessions),
    async (req, res, next) => {
      try {
        if (Object.keys(req.query).length)
          throw new DashboardError("invalid_input");
        if (!dashboard) throw new DashboardError();
        sendSuccess(res, await dashboard(actorFor(req)));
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
