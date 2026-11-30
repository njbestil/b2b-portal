import { Router, type Request } from "express";
import {
  authorize,
  actorFor,
  authorizationHttpError,
} from "./authorization-middleware.js";
import type { SessionService } from "./services/sessions.js";
import {
  DiagnosticsError,
  type DiagnosticsService,
} from "./services/diagnostics.js";
import {
  portalConfiguration,
  type PortalConfiguration,
  ConfigurationError,
} from "./services/portal-configuration.js";
import { AuthorizationError } from "./services/authorization.js";
import { SessionError } from "./services/session-state.js";
import { HttpError, sendSuccess } from "./http.js";
export function createPortalConfigurationRouter(
  sessions?: SessionService,
  diagnostics?: DiagnosticsService,
) {
  const router = Router(),
    results = new WeakMap<Request, PortalConfiguration>();
  const error = (e: unknown) =>
    e instanceof AuthorizationError || e instanceof SessionError
      ? authorizationHttpError(e)
      : e instanceof HttpError
        ? e
        : new HttpError(
            503,
            e instanceof DiagnosticsError && e.code === "busy"
              ? "CONFIGURATION_BUSY"
              : "CONFIGURATION_UNAVAILABLE",
            "Portal configuration is temporarily unavailable.",
          );
  router.get(
    "/api/v1/admin/configuration",
    authorize("diagnostics.read", sessions),
    async (req, _res, next) => {
      try {
        if (Object.keys(req.query).length)
          throw new HttpError(
            400,
            "INVALID_CONFIGURATION_QUERY",
            "Configuration does not accept selectors.",
          );
        if (!diagnostics) throw new ConfigurationError();
        results.set(
          req,
          portalConfiguration(await diagnostics.report(actorFor(req))),
        );
        next();
      } catch (e) {
        next(error(e));
      }
    },
    // Re-admit through real provider-backed sessions after probes, just as diagnostics.
    authorize("diagnostics.read", sessions),
    (req, res, next) => {
      try {
        if (!diagnostics) throw new ConfigurationError();
        diagnostics.checkAccess(actorFor(req));
        const result = results.get(req);
        if (!result) throw new ConfigurationError();
        sendSuccess(res, result);
      } catch (e) {
        next(error(e));
      }
    },
  );
  return router;
}
