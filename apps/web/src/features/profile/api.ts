import type { SessionClient, SessionUser } from "../authentication/session";
import {
  createApiTransport,
  object,
  safeText,
  entityId,
  RemoteError,
  type ApiTransport,
} from "../../shared/remote";
export interface SelfProfile extends SessionUser {
  email: string | null;
  mobile: string | null;
  status: "ACTIVE";
  version: string;
}
type ProfileIdentity = Pick<
  SessionUser,
  "id" | "companyId" | "role" | "mustChangePassword"
>;
export function profile(v: unknown, u: ProfileIdentity): SelfProfile {
  if (
    !object(v) ||
    !entityId(v.id) ||
    v.id !== u.id ||
    v.role !== u.role ||
    v.companyId !== u.companyId ||
    v.mustChangePassword !== false ||
    v.status !== "ACTIVE" ||
    !safeText(v.displayName, 160) ||
    !(v.email === null || safeText(v.email, 254)) ||
    !(v.mobile === null || safeText(v.mobile, 40)) ||
    typeof v.version !== "string" ||
    !/^[a-f0-9]{64}$/.test(v.version)
  )
    throw new RemoteError("unavailable");
  return {
    id: v.id,
    companyId: u.companyId,
    role: u.role,
    displayName: v.displayName,
    email: v.email as string | null,
    mobile: v.mobile as string | null,
    status: "ACTIVE",
    mustChangePassword: false,
    version: v.version,
  };
}
export function contactErrors(name: string, mobile: string) {
  return {
    displayName: safeText(name.trim(), 160)
      ? ""
      : "Enter a name of up to 160 characters.",
    mobile:
      !mobile.trim() || safeText(mobile.trim(), 40)
        ? ""
        : "Enter a mobile number of up to 40 characters.",
  };
}
export function passwordErrors(current: string, next: string, confirm: string) {
  return {
    currentPassword:
      current.length && new TextEncoder().encode(current).byteLength <= 1024
        ? ""
        : "Enter your current password.",
    newPassword:
      current !== next &&
      new TextEncoder().encode(next).byteLength <= 1024 &&
      Array.from(next).length >= 8 &&
      /\p{Lu}/u.test(next) &&
      /\p{N}/u.test(next) &&
      /[\p{P}\p{S}]/u.test(next)
        ? ""
        : "Use a different password with at least 8 characters, an uppercase letter, a number and a symbol.",
    confirmPassword:
      next === confirm && !!confirm ? "" : "Enter the same new password again.",
  };
}
export class ProfileClient {
  private transport: ApiTransport;
  constructor(
    private session: SessionClient,
    private user: ProfileIdentity,
    transport?: ApiTransport,
  ) {
    this.transport =
      transport ?? createApiTransport((p, i) => session.request(p, i));
  }
  private normal() {
    if (this.user.mustChangePassword) throw new RemoteError("forbidden");
  }
  async read(signal: AbortSignal) {
    this.normal();
    return profile(
      await this.transport({ path: "/api/v1/profile", method: "GET" }, signal),
      this.user,
    );
  }
  async update(
    p: SelfProfile,
    name: string,
    mobile: string,
    signal: AbortSignal,
  ) {
    this.normal();
    if (
      p.id !== this.user.id ||
      Object.values(contactErrors(name, mobile)).some(Boolean) ||
      !/^[a-f0-9]{64}$/.test(p.version)
    )
      throw new RemoteError("invalid");
    const expected = this.session.snapshot();
    const result = profile(
      await this.transport(
        {
          path: "/api/v1/profile",
          method: "PATCH",
          body: {
            version: p.version,
            displayName: name.trim(),
            mobile: mobile.trim() || null,
          },
        },
        signal,
      ),
      this.user,
    );
    if (expected?.id === result.id && this.session.snapshot() === expected)
      this.session.updateSelfLabel(expected, result.displayName);
    return result;
  }
  async password(
    current: string,
    next: string,
    confirm: string,
    signal: AbortSignal,
  ) {
    this.normal();
    if (Object.values(passwordErrors(current, next, confirm)).some(Boolean))
      throw new RemoteError("invalid");
    const expected = this.session.snapshot();
    try {
      const v = await this.transport(
        {
          path: "/api/v1/profile/password",
          method: "POST",
          body: { currentPassword: current, newPassword: next },
        },
        signal,
      );
      if (!object(v) || v.requiresLogin !== true)
        throw new RemoteError("unavailable");
      if (expected && this.session.snapshot() === expected)
        this.session.clear("password-changed");
    } catch (e) {
      if (
        e instanceof RemoteError &&
        e.code === "unavailable" &&
        expected &&
        this.session.snapshot() === expected
      )
        this.session.clear("password-uncertain");
      throw e;
    }
  }
}
