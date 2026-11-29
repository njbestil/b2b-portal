import { Router } from "express";
import type { SessionService } from "./services/sessions.js";
import {
  AuditQueryError,
  type AuditQueryService,
} from "./services/audit-query.js";
import {
  authorize,
  actorFor,
  authorizationHttpError,
} from "./authorization-middleware.js";
import { SessionError } from "./services/session-state.js";
import { AuthorizationError } from "./services/authorization.js";
import { HttpError, sendSuccess } from "./http.js";
export function createAuditQueryRouter(
  sessions?: SessionService,
  service?: AuditQueryService,
) {
  const router = Router();
  router.get(
    "/api/v1/admin/audit-logs",
    authorize("audit.read", sessions),
    async (request, response, next) => {
      response.setHeader("Cache-Control", "no-store");
      try {
        if (!service) throw new AuditQueryError("unavailable");
        sendSuccess(
          response,
          await service.list(actorFor(request), request.query),
        );
      } catch (e) {
        next(
          e instanceof SessionError || e instanceof AuthorizationError
            ? authorizationHttpError(e)
            : e instanceof AuditQueryError && e.code === "invalid_input"
              ? new HttpError(
                  400,
                  "INVALID_AUDIT_QUERY",
                  "Check audit filters and pagination.",
                )
              : new HttpError(
                  503,
                  "AUDIT_UNAVAILABLE",
                  "Audit records are temporarily unavailable.",
                ),
        );
      }
    },
  );
  return router;
}
