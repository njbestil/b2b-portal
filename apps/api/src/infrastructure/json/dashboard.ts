import { lstat } from "node:fs/promises";
import { join } from "node:path";
import type { DashboardRepository } from "../../repositories/dashboard.js";
import type { JsonSecurityCoordinator } from "./security.js";
import { readJsonSecurityAccount } from "./security-account.js";
import { createJsonSessionFile } from "./session-file.js";
import { createJsonSalesAssignmentFile } from "./sales-assignment-file.js";
import { currentProfileActor } from "../self-profile-state.js";
import {
  DashboardError,
  openDashboardStatuses,
  dashboardExceptionStatuses,
} from "../../services/dashboard.js";
import { SessionError } from "../../services/session-state.js";
export function createJsonDashboard(
  security: JsonSecurityCoordinator,
  now = Date.now,
): DashboardRepository {
  const sessions = createJsonSessionFile(security.directory),
    assignments = createJsonSalesAssignmentFile(security);
  return {
    read: (a) =>
      security.run(async () => {
        try {
          try {
            await lstat(join(security.directory, "application_intent.json"));
            throw new DashboardError();
          } catch (e) {
            if (!(e instanceof Error && "code" in e && e.code === "ENOENT"))
              throw e;
          }
          const admit = async () => {
            const u = currentProfileActor(
              a,
              await readJsonSecurityAccount(security, a.userId),
              (await sessions.read()).find((s) => s.id === a.sessionId) ?? null,
              now(),
            );
            if (
              ["INTERNAL_ADMIN", "SALES_STAFF"].includes(u.role) &&
              u.companyId !== null
            )
              throw new SessionError("restricted");
          };
          await admit();
          const observedAt = new Date(now()).toISOString(),
            companies = await security.store.read("companies");
          let allowed = new Set<string>();
          if (a.role === "SALES_STAFF") {
            const { rows } = await assignments.read();
            allowed = new Set(
              rows
                .filter(
                  (r) =>
                    r.salesStaffUserId === a.userId &&
                    r.active &&
                    r.isPrimary &&
                    r.endedAt === null &&
                    Date.parse(r.createdAt) <= now(),
                )
                .map((r) => r.companyId),
            );
          }
          const scoped = companies.filter(
            (c) =>
              a.role === "INTERNAL_ADMIN" ||
              (a.role === "SALES_STAFF"
                ? c.status === "ACTIVE" && allowed.has(c.id)
                : c.id === a.companyId && c.status === "ACTIVE"),
          );
          const names = new Map(scoped.map((c) => [c.id, c.legalName])),
            rows = (await security.store.read("orders")).filter((r) =>
              names.has(r.companyId),
            ),
            sorted = rows
              .filter((r) => r.status !== "DRAFT")
              .sort(
                (a, b) =>
                  b.createdAt.localeCompare(a.createdAt) ||
                  a.id.localeCompare(b.id),
              ),
            project = (r: (typeof rows)[number]) => ({
              id: r.id,
              companyId: r.companyId,
              companyName: names.get(r.companyId)!,
              orderNumber: r.orderNumber,
              createdAt: r.createdAt,
              status: r.status,
              integrationStatus: r.integrationStatus,
            });
          const result = {
            observedAt,
            counts: {
              companies: scoped.length,
              activeCompanies: scoped.filter((c) => c.status === "ACTIVE")
                .length,
              pendingCompanies: scoped.filter((c) => c.status === "PENDING")
                .length,
              orders: rows.length,
              openOrders: rows.filter((r) =>
                openDashboardStatuses.includes(r.status),
              ).length,
              fulfillingOrders: rows.filter((r) => r.status === "FULFILLING")
                .length,
              awaitingConfirmation: rows.filter(
                (r) => r.status === "PENDING_CUSTOMER_CONFIRMATION",
              ).length,
              deliveredOrders: rows.filter((r) => r.status === "DELIVERED")
                .length,
              erpExceptions: rows.filter((r) =>
                dashboardExceptionStatuses.includes(r.integrationStatus),
              ).length,
            },
            recent: sorted.slice(0, 6).map(project),
            attention: sorted
              .filter(
                (r) =>
                  r.status === "PENDING_CUSTOMER_CONFIRMATION" ||
                  dashboardExceptionStatuses.includes(r.integrationStatus),
              )
              .slice(0, 5)
              .map(project),
          };
          await admit();
          return result;
        } catch (e) {
          if (e instanceof SessionError || e instanceof DashboardError) throw e;
          throw new DashboardError();
        }
      }),
  };
}
