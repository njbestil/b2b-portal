import { Router } from "express";
import {
  authorize,
  actorFor,
  authorizationHttpError,
} from "./authorization-middleware.js";
import type { SessionService } from "./services/sessions.js";
import { AdminOrderError, type AdminOrders } from "./services/admin-orders.js";
import { AccountStatusError } from "./services/account-status.js";
import { AuthorizationError } from "./services/authorization.js";
import { SessionError } from "./services/session-state.js";
import { HttpError, sendSuccess } from "./http.js";
export function createAdminOrdersRouter(
  sessions?: SessionService,
  orders?: AdminOrders,
) {
  const router = Router();
  for (const detail of [false, true])
    router.get(
      "/api/v1/admin/companies/:companyId/orders" + (detail ? "/:orderId" : ""),
      authorize("accounts.status.read", sessions),
      async (req, res, next) => {
        try {
          if (!orders) throw new AdminOrderError("unavailable");
          if (
            Object.keys(req.query).some(
              (k) =>
                detail ||
                !["offset", "limit", "search", "status", "from", "to"].includes(
                  k,
                ),
            )
          )
            throw new AdminOrderError("invalid_input");
          const number = (v: unknown, d: number) => {
            if (v === undefined) return d;
            if (typeof v !== "string" || !/^(0|[1-9][0-9]*)$/.test(v))
              throw new AdminOrderError("invalid_input");
            return Number(v);
          };
          const data = detail
            ? {
                order: await orders.detail(
                  actorFor(req),
                  req.params.companyId,
                  req.params.orderId,
                ),
              }
            : await orders.list(
                actorFor(req),
                req.params.companyId,
                {
                  offset: number(req.query.offset, 0),
                  limit: number(req.query.limit, 20),
                },
                Object.fromEntries(
                  Object.entries(req.query).filter(
                    ([k]) => !["offset", "limit"].includes(k),
                  ),
                ),
              );
          sendSuccess(res, data);
        } catch (e) {
          next(
            e instanceof AuthorizationError || e instanceof SessionError
              ? authorizationHttpError(e)
              : new HttpError(
                  e instanceof AdminOrderError && e.code === "not_found"
                    ? 404
                    : (e instanceof AdminOrderError ||
                          e instanceof AccountStatusError) &&
                        e.code === "invalid_input"
                      ? 400
                      : e instanceof AccountStatusError &&
                          e.code === "forbidden"
                        ? 403
                        : 503,
                  "ADMIN_ORDER_UNAVAILABLE",
                  "Order inspection could not be confirmed.",
                ),
          );
        }
      },
    );
  return router;
}
