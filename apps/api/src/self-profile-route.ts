import { Router, json, type RequestHandler } from "express";
import {
  ProfileError,
  type SelfProfileService,
} from "./services/self-profile.js";
import type { SessionService } from "./services/sessions.js";
import { SessionError } from "./services/session-state.js";
import { AuthorizationError } from "./services/authorization.js";
import {
  authorize,
  actorFor,
  authorizationHttpError,
} from "./authorization-middleware.js";
import { HttpError, sendSuccess, requestIdFor } from "./http.js";
export function createSelfProfileRouter(
  sessions?: SessionService,
  service?: SelfProfileService,
) {
  const router = Router(),
    path = "/api/v1/profile";
  const handle: RequestHandler = async (req, res, next) => {
    try {
      if (!service) throw new ProfileError("unavailable");
      if (Object.keys(req.query).length)
        throw new ProfileError("invalid_input");
      const a = actorFor(req),
        result =
          req.method === "GET"
            ? await service.read(a)
            : req.method === "PATCH"
              ? await service.update(a, req.body, requestIdFor(res))
              : await service.password(a, req.body, requestIdFor(res));
      sendSuccess(res, result);
    } catch (e) {
      next(
        e instanceof SessionError || e instanceof AuthorizationError
          ? authorizationHttpError(e)
          : e instanceof ProfileError && e.code === "conflict"
            ? new HttpError(
                409,
                "PROFILE_CONFLICT",
                "Profile changed. Refresh before editing.",
              )
            : e instanceof ProfileError &&
                (e.code === "invalid_input" || e.code === "invalid_credentials")
              ? new HttpError(
                  400,
                  "INVALID_PROFILE_REQUEST",
                  "Check the supplied profile or password details.",
                )
              : new HttpError(
                  503,
                  "PROFILE_UNAVAILABLE",
                  "Profile operation could not be confirmed. Refresh before another action.",
                ),
      );
    }
  };
  const attempts = new Map<string, { count: number; until: number }>();
  let active = 0;
  const guard: RequestHandler = (req, res, next) => {
    if (!req.is("application/json")) {
      next(
        new HttpError(
          415,
          "UNSUPPORTED_MEDIA_TYPE",
          "A JSON body is required.",
        ),
      );
      return;
    }
    const now = Date.now();
    for (const [id, e] of attempts) if (e.until <= now) attempts.delete(id);
    const key = actorFor(req).userId,
      e = attempts.get(key);
    if (active >= 10 || (e && e.count >= 10) || (!e && attempts.size >= 1000)) {
      next(
        new HttpError(
          429,
          "PROFILE_RATE_LIMITED",
          "Too many attempts. Wait before trying again.",
        ),
      );
      return;
    }
    attempts.set(key, {
      count: (e?.count ?? 0) + 1,
      until: e?.until ?? now + 60000,
    });
    active++;
    let done = false;
    const release = () => {
      if (!done) {
        done = true;
        active--;
      }
    };
    res.once("finish", release);
    res.once("close", release);
    next();
  };
  router.get(path, authorize("profile.read", sessions), handle);
  router.patch(
    path,
    authorize("profile.read", sessions),
    guard,
    json({ limit: "8kb", inflate: false, strict: true }),
    handle,
  );
  router.post(
    path + "/password",
    authorize("profile.read", sessions),
    guard,
    json({ limit: "8kb", inflate: false, strict: true }),
    handle,
  );
  return router;
}
