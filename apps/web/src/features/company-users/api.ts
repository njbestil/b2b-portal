import type { SessionClient, SessionUser } from "../authentication/session";
import {
  createApiTransport,
  object,
  entityId,
  safeText,
  RemoteError,
  type ApiTransport,
} from "../../shared/remote";
export interface CompanyUser {
  id: string;
  companyId: string;
  displayName: string;
  email: string | null;
  role: "CUSTOMER_ADMIN" | "CUSTOMER_USER";
  status: "PENDING" | "ACTIVE" | "SUSPENDED" | "REJECTED" | "DEACTIVATED";
  mustChangePassword: boolean | null;
}
export interface NewUser {
  displayName: string;
  email: string;
  temporaryPassword: string;
}
export const blankNewUser: NewUser = {
  displayName: "",
  email: "",
  temporaryPassword: "",
};
export function newUserErrors(input: NewUser) {
  const errors: Partial<Record<keyof NewUser, string>> = {};
  if (!safeText(input.displayName.trim(), 160))
    errors.displayName = "Enter a name of up to 160 characters.";
  if (
    !safeText(input.email.trim(), 254) ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())
  )
    errors.email = "Enter a valid business email.";
  if (
    !input.temporaryPassword.length ||
    new TextEncoder().encode(input.temporaryPassword).byteLength > 1024
  )
    errors.temporaryPassword =
      "Enter a temporary password of up to 1,024 bytes.";
  return errors;
}
export const canDeactivate = (u: CompanyUser, ownId: string) =>
  u.id !== ownId &&
  u.role === "CUSTOMER_USER" &&
  ["ACTIVE", "SUSPENDED"].includes(u.status);
export function companyUser(v: unknown, companyId: string): CompanyUser {
  if (
    !object(v) ||
    !entityId(v.id) ||
    v.companyId !== companyId ||
    !safeText(v.displayName, 160) ||
    !(
      v.email === null ||
      (safeText(v.email, 254) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))
    ) ||
    !["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(v.role as string) ||
    !["PENDING", "ACTIVE", "SUSPENDED", "REJECTED", "DEACTIVATED"].includes(
      v.status as string,
    ) ||
    !(
      v.mustChangePassword === null || typeof v.mustChangePassword === "boolean"
    )
  )
    throw new RemoteError("unavailable");
  return {
    id: v.id,
    companyId,
    displayName: v.displayName,
    email: v.email as string | null,
    role: v.role as CompanyUser["role"],
    status: v.status as CompanyUser["status"],
    mustChangePassword: v.mustChangePassword as boolean | null,
  };
}
export class CompanyUsersClient {
  private transport: ApiTransport;
  constructor(
    client: SessionClient,
    private user: SessionUser,
    transport?: ApiTransport,
  ) {
    this.transport =
      transport ?? createApiTransport((p, i) => client.request(p, i));
  }
  private normal() {
    if (
      this.user.role !== "CUSTOMER_ADMIN" ||
      this.user.mustChangePassword ||
      !entityId(this.user.companyId)
    )
      throw new RemoteError("forbidden");
    return this.user.companyId;
  }
  async list(offset: number, signal: AbortSignal) {
    const company = this.normal();
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
      throw new RemoteError("invalid");
    const v = await this.transport(
      {
        path: `/api/v1/customer-users?offset=${offset}&limit=20`,
        method: "GET",
      },
      signal,
    );
    if (
      !object(v) ||
      !Array.isArray(v.items) ||
      v.items.length > 20 ||
      v.offset !== offset ||
      v.limit !== 20 ||
      !Number.isSafeInteger(v.total) ||
      (v.total as number) < 0 ||
      (v.items.length > 0 && offset + v.items.length > (v.total as number))
    )
      throw new RemoteError("unavailable");
    const items = v.items.map((r) => companyUser(r, company));
    if (new Set(items.map((r) => r.id)).size !== items.length)
      throw new RemoteError("unavailable");
    return { items, total: v.total as number };
  }
  async create(input: NewUser, signal: AbortSignal) {
    const company = this.normal();
    if (Object.keys(newUserErrors(input)).length)
      throw new RemoteError("invalid");
    const v = await this.transport(
      {
        path: "/api/v1/customer-users",
        method: "POST",
        body: {
          displayName: input.displayName.trim(),
          email: input.email.trim().toLowerCase(),
          temporaryPassword: input.temporaryPassword,
        },
      },
      signal,
    );
    if (!object(v)) throw new RemoteError("unavailable");
    const row = companyUser(v.user, company);
    if (
      row.role !== "CUSTOMER_USER" ||
      row.status !== "ACTIVE" ||
      row.mustChangePassword !== true
    )
      throw new RemoteError("unavailable");
    return row;
  }
  async deactivate(input: CompanyUser, signal: AbortSignal) {
    const company = this.normal();
    if (
      !entityId(input.id) ||
      input.companyId !== company ||
      !canDeactivate(input, this.user.id)
    )
      throw new RemoteError("forbidden");
    const v = await this.transport(
      {
        path: `/api/v1/customer-users/${input.id}/deactivate`,
        method: "POST",
        body: { expectedStatus: input.status },
      },
      signal,
    );
    if (!object(v)) throw new RemoteError("unavailable");
    const row = companyUser(v.user, company);
    if (
      row.id !== input.id ||
      row.role !== "CUSTOMER_USER" ||
      row.status !== "DEACTIVATED"
    )
      throw new RemoteError("unavailable");
    return row;
  }
}
