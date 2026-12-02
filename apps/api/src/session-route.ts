import { authorize, actorFor } from "./authorization-middleware.js";
import { sessionHttpError } from "./authentication-http.js";
export { accessBearer, sessionHttpError } from "./authentication-http.js";
import { Router, json } from "express";
import type { SessionService } from "./services/sessions.js";
import { SessionError } from "./services/session-state.js";
import { HttpError, requestIdFor, sendSuccess } from "./http.js";
import {
  browserSession,
  browserRefreshProof,
  browserTokenResult,
  clearBrowserSession,
  type BrowserSessionOptions,
} from "./browser-session.js";

export function createSessionRouter(
  service?: SessionService,
  browserOptions: BrowserSessionOptions = {},
) {
  const router = Router(),
    attempts = new Map<string, { count: number; until: number }>();
  let inFlight = 0;
  router.post(
    "/api/v1/auth/refresh",
    (request, response, next) => {
      response.setHeader("Cache-Control", "no-store");
      try {
        browserSession(request);
      } catch (error) {
        next(error);
        return;
      }
      const time = Date.now(),
        key = request.ip ?? "unknown";
      for (const [ip, row] of attempts)
        if (row.until <= time) attempts.delete(ip);
      const entry = attempts.get(key);
      if ((entry && entry.count >= 30) || (!entry && attempts.size >= 1000)) {
        response.setHeader(
          "Retry-After",
          String(
            Math.max(
              1,
              Math.ceil(((entry?.until ?? time + 60000) - time) / 1000),
            ),
          ),
        );
        next(
          new HttpError(
            429,
            "REFRESH_RATE_LIMITED",
            "Too many authentication attempts.",
          ),
        );
        return;
      }
      attempts.set(key, {
        count: (entry?.count ?? 0) + 1,
        until: entry?.until ?? time + 60000,
      });
      if (!request.is("application/json")) {
        next(
          new HttpError(
            415,
            "UNSUPPORTED_MEDIA_TYPE",
            "A JSON request body is required.",
          ),
        );
        return;
      }
      if (inFlight >= 8) {
        next(sessionHttpError(new SessionError("unavailable")));
        return;
      }
      inFlight++;
      let released = false;
      const release = () => {
        if (!released) {
          released = true;
          inFlight--;
        }
      };
      response.once("finish", release);
      response.once("close", release);
      next();
    },
    json({ limit: "4kb", inflate: false }),
    async (request, response, next) => {
      try {
        if (!service) throw new SessionError("unavailable");
        const browser = browserSession(request);
        const result = await service.refresh(
          browser ? browserRefreshProof(request) : request.body,
          requestIdFor(response),
        );
        sendSuccess(
          response,
          browser
            ? browserTokenResult(request, response, result, browserOptions)
            : result,
        );
      } catch (error) {
        if (
          browserSession(request) &&
          error instanceof SessionError &&
          error.code === "invalid_proof"
        )
          clearBrowserSession(request, response, browserOptions);
        next(sessionHttpError(error));
      }
    },
  );
  router.get(
    "/api/v1/auth/me",
    authorize("profile.read", service),
    async (request, response, next) => {
      response.setHeader("Cache-Control", "no-store");
      try {
        const principal = actorFor(request);
        sendSuccess(response, {
          user: {
            id: principal.userId,
            role: principal.role,
            companyId: principal.companyId,
            mustChangePassword: principal.mustChangePassword,
          },
        });
      } catch (error) {
        next(sessionHttpError(error));
      }
    },
  );
  return router;
}
