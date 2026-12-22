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
import { dubaiDay } from "../../services/dashboard-analytics.js";
export function createJsonDashboard(
  security: JsonSecurityCoordinator,
  now = Date.now,
): DashboardRepository {
  const sessions = createJsonSessionFile(security.directory),
    assignments = createJsonSalesAssignmentFile(security);
  return {
    read: (a, filter) =>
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
          if (
            a.role === "SALES_STAFF" ||
            (a.role === "INTERNAL_ADMIN" && !filter)
          ) {
            const { rows } = await assignments.read();
            allowed = new Set(
              rows
                .filter(
                  (r) =>
                    (a.role === "INTERNAL_ADMIN" ||
                      r.salesStaffUserId === a.userId) &&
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
              total: r.submittedSnapshot
                ? {
                    amount: r.submittedSnapshot.total,
                    currency: r.submittedSnapshot.currency,
                  }
                : null,
            });
          const admin = a.role === "INTERNAL_ADMIN";
          const filtered =
            admin && filter
              ? sorted.filter((row) => {
                  const day = dubaiDay(Date.parse(row.createdAt));
                  return (
                    day >= filter.from &&
                    day <= filter.to &&
                    (!filter.status || row.status === filter.status)
                  );
                })
              : null;
          const result = {
            ...(filtered ? { filteredCount: filtered.length } : {}),
            ...(admin && !filter
              ? {
                  groups: sorted.map((r) => ({
                    day: dubaiDay(Date.parse(r.createdAt)),
                    companyId: r.companyId,
                    companyName: names.get(r.companyId)!,
                    status: r.status,
                    count: 1,
                    amount: r.submittedSnapshot?.total ?? null,
                    currency: r.submittedSnapshot?.currency ?? null,
                  })),
                  operations: {
                    unassigned: scoped.filter(
                      (c) => c.status === "ACTIVE" && !allowed.has(c.id),
                    ).length,
                    cancellations: null,
                    lastSync: null,
                    oldestApplication: null,
                    failed: rows.filter((r) => r.integrationStatus === "FAILED")
                      .length,
                    retrying: rows.filter(
                      (r) => r.integrationStatus === "RETRYING",
                    ).length,
                    oldestFailure:
                      sorted
                        .filter((r) => r.integrationStatus === "FAILED")
                        .at(-1)?.createdAt ?? null,
                    oldestConfirmation:
                      sorted
                        .filter(
                          (r) => r.status === "PENDING_CUSTOMER_CONFIRMATION",
                        )
                        .at(-1)?.createdAt ?? null,
                  },
                }
              : {}),
            observedAt,
            counts: {
              companies: scoped.length,
              activeCompanies: scoped.filter((c) => c.status === "ACTIVE")
                .length,
              pendingCompanies: scoped.filter((c) => c.status === "PENDING")
                .length,
              orders: rows.length,
              ordersToday: sorted.filter(
                (r) =>
                  new Date(Date.parse(r.createdAt) + 4 * 60 * 60 * 1000)
                    .toISOString()
                    .slice(0, 10) ===
                  new Date(Date.parse(observedAt) + 4 * 60 * 60 * 1000)
                    .toISOString()
                    .slice(0, 10),
              ).length,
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
            recent:
              filtered && filter
                ? filtered
                    .slice(filter.offset, filter.offset + (filter.limit ?? 6))
                    .map(project)
                : sorted.slice(0, 6).map(project),
            attention: sorted
              .filter(
                (r) =>
                  r.status === "PENDING_CUSTOMER_CONFIRMATION" ||
                  (a.role !== "INTERNAL_ADMIN" &&
                    dashboardExceptionStatuses.includes(r.integrationStatus)),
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
