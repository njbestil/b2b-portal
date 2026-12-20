import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AdminOrderRepository } from "../../repositories/admin-orders.js";
import type { AdminCompanyActor } from "../../repositories/admin-companies.js";
import type { JsonSecurityCoordinator } from "./security.js";
import { createJsonSessionFile } from "./session-file.js";
import { readJsonSecurityAccount } from "./security-account.js";
import { adminCompanyActor } from "../admin-company-state.js";
import { AccountStatusError } from "../../services/account-status.js";
import { SessionError } from "../../services/session-state.js";
import { AdminOrderError } from "../../services/admin-orders.js";
import { catalogFold } from "../../services/catalog-filters.js";
export function createJsonAdminOrders(
  security: JsonSecurityCoordinator,
  now = Date.now,
): AdminOrderRepository {
  const sessions = createJsonSessionFile(security.directory);
  async function extra(name: string): Promise<unknown> {
    const path = join(security.directory, name);
    try {
      const stat = await lstat(path);
      if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        stat.size > 10 * 1024 * 1024
      )
        throw new AdminOrderError("unavailable");
    } catch (e) {
      if (e instanceof Error && "code" in e && e.code === "ENOENT") return null;
      throw e;
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(await readFile(path)),
    );
  }
  const run = <T>(
    a: AdminCompanyActor,
    company: string | null,
    work: () => Promise<T>,
  ) =>
    security.run(async () => {
      try {
        if ((await extra("application_intent.json")) !== null)
          throw new AdminOrderError("unavailable");
        const admit = async () => {
          const u = await readJsonSecurityAccount(security, a.userId),
            s =
              (await sessions.read()).find((r) => r.id === a.sessionId) ?? null;
          adminCompanyActor(a, u, s, now());
          if (u?.companyId !== null) throw new AccountStatusError("forbidden");
        };
        await admit();
        if (
          company !== null &&
          !(await security.store.read("companies")).some(
            (c) => c.id === company,
          )
        )
          throw new AdminOrderError("not_found");
        const result = await work();
        await admit();
        return result;
      } catch (e) {
        if (
          e instanceof SessionError ||
          e instanceof AccountStatusError ||
          e instanceof AdminOrderError
        )
          throw e;
        throw new AdminOrderError("unavailable");
      }
    });
  return {
    list: (a, company, p, f) =>
      run(a, company, async () => {
        const companies = new Map(
          (await security.store.read("companies")).map((c) => [
            c.id,
            c.legalName,
          ]),
        );
        const users = new Map(
          (await security.store.read("users")).map((u) => [u.id, u]),
        );
        const matching = (await security.store.read("orders"))
          .map((r) => {
            const user = users.get(r.createdByUserId);
            return {
              ...r,
              customer: companies.get(r.companyId) ?? null,
              creatorName:
                user &&
                (user.companyId === r.companyId || user.companyId === null)
                  ? user.displayName
                  : null,
              source: r.creationOrigin?.source ?? null,
              amount: r.submittedSnapshot?.total ?? null,
              currency: r.submittedSnapshot?.currency ?? null,
            };
          })
          .filter(
            (r) =>
              (company === null || r.companyId === company) &&
              (!f.source || r.source === f.source) &&
              (!f.creator ||
                catalogFold(r.creatorName ?? "").includes(f.creator)) &&
              (!f.search ||
                catalogFold(r.orderNumber ?? "").includes(f.search)) &&
              (!f.from || r.createdAt.slice(0, 10) >= f.from) &&
              (!f.to || r.createdAt.slice(0, 10) <= f.to),
          );
        const counts: Record<string, number> = {};
        for (const r of matching)
          counts[r.status] = (counts[r.status] ?? 0) + 1;
        const rows = matching
          .filter((r) =>
            f.statuses
              ? f.statuses.includes(r.status)
              : !f.status || r.status === f.status,
          )
          .sort(
            (a, b) =>
              b.createdAt.localeCompare(a.createdAt) ||
              a.id.localeCompare(b.id),
          );
        return {
          counts,
          total: rows.length,
          items: rows.slice(p.offset, p.offset + p.limit),
        };
      }),
    detail: (a, company, id) =>
      run(a, company, async () => {
        const r = (await security.store.read("orders")).find(
          (r) => r.companyId === company && r.id === id,
        );
        if (!r) return null;
        const users = await security.store.read("users"),
          u = users.find(
            (u) =>
              u.id === r.createdByUserId &&
              (u.companyId === company ||
                (u.companyId === null &&
                  ["SALES_STAFF", "INTERNAL_ADMIN"].includes(u.role))),
          );
        let current = null;
        if (
          !r.submittedSnapshot &&
          ["DRAFT", "PENDING_CUSTOMER_CONFIRMATION"].includes(r.status) &&
          r.items !== undefined
        ) {
          const raw = await extra("delivery_addresses.json");
          if (raw !== null && !Array.isArray(raw))
            throw new AdminOrderError("unavailable");
          const matches = (raw ?? ([] as unknown[])) as {
            id: string;
            companyId: string;
            label: string;
            address: { line1: string };
          }[];
          const found = matches.filter(
            (d) => d.companyId === company && d.id === r.deliveryAddressId,
          );
          if (found.length > 1) throw new AdminOrderError("unavailable");
          const d = found[0];
          current = {
            items: [...r.items],
            deliveryAddressId: r.deliveryAddressId ?? null,
            delivery: d
              ? { id: d.id, label: d.label, address: d.address?.line1 }
              : null,
          };
        }
        const proof = r.confirmation,
          maker = users.find((u) => u.id === r.createdByUserId);
        const approver =
          proof?.status === "CONFIRMED" &&
          proof.companyId === company &&
          proof.orderId === id &&
          proof.decidedByUserId === proof.customerUserId &&
          maker?.role === "SALES_STAFF" &&
          maker.companyId === null &&
          users.some(
            (u) =>
              u.id === proof.decidedByUserId &&
              u.companyId === company &&
              ["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(u.role),
          )
            ? proof.decidedByUserId
            : null;
        return {
          ...r,
          snapshot: r.submittedSnapshot ?? null,
          confirmedByUserId: approver ?? r.ownership?.at(-1)?.owner ?? null,
          creator: u
            ? { id: u.id, displayName: u.displayName, role: u.role }
            : null,
          current,
        };
      }),
  };
}
