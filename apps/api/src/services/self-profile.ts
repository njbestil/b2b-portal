import type {
  SelfProfileRepository,
  ProfileFields,
  ProfileActor,
  SelfProfile,
} from "../repositories/self-profile.js";
import { requirePermission, type AuthorizedActor } from "./authorization.js";
import { validNewPassword } from "./password-policy.js";
import type { AuditInput } from "../repositories/audit.js";
export class ProfileError extends Error {
  constructor(
    readonly code:
      "invalid_input" | "invalid_credentials" | "conflict" | "unavailable",
  ) {
    super("Profile operation could not be confirmed.");
    this.name = "ProfileError";
  }
}
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" &&
  !!v.trim() &&
  v.length <= max &&
  !Array.from(v).some((c) => {
    const n = c.codePointAt(0)!;
    return n < 32 || (n >= 127 && n <= 159) || (n >= 0xd800 && n <= 0xdfff);
  });
export function profileFields(v: unknown): ProfileFields {
  if (
    !object(v) ||
    Object.keys(v).sort().join(",") !== "displayName,mobile,version" ||
    !text(v.displayName, 160) ||
    v.displayName !== v.displayName.trim() ||
    !(
      v.mobile === null ||
      (text(v.mobile, 40) && v.mobile === v.mobile.trim())
    ) ||
    typeof v.version !== "string" ||
    !/^[a-f0-9]{64}$/.test(v.version)
  )
    throw new ProfileError("invalid_input");
  return { displayName: v.displayName, mobile: v.mobile, version: v.version };
}
function identity(a: AuthorizedActor): ProfileActor {
  requirePermission(a, "profile.read");
  return {
    userId: a.userId,
    sessionId: a.sessionId,
    role: a.role,
    companyId: a.companyId,
    accessExpiresAt: a.accessExpiresAt,
  };
}
function projection(p: SelfProfile, a: ProfileActor): SelfProfile {
  if (
    !p ||
    p.id !== a.userId ||
    p.companyId !== a.companyId ||
    p.role !== a.role ||
    p.status !== "ACTIVE" ||
    p.mustChangePassword !== false ||
    !text(p.displayName, 160) ||
    !(p.email === null || text(p.email, 254)) ||
    !(p.mobile === null || text(p.mobile, 40)) ||
    !/^[a-f0-9]{64}$/.test(p.version)
  )
    throw new ProfileError("unavailable");
  return {
    id: p.id,
    companyId: p.companyId,
    displayName: p.displayName,
    email: p.email,
    mobile: p.mobile,
    role: p.role,
    status: p.status,
    mustChangePassword: false,
    version: p.version,
  };
}
export function createSelfProfile(
  repo: SelfProfileRepository,
  verify: (password: string, hash: string | null) => Promise<boolean>,
  hash: (password: string) => Promise<string>,
  audit: (input: AuditInput) => Promise<unknown>,
) {
  async function record(
    a: ProfileActor,
    action: string,
    requestId: string,
    outcome: "success" | "denied" = "success",
  ) {
    try {
      await audit({
        companyId: a.companyId,
        actorUserId: a.userId,
        actorRole: a.role as AuthorizedActor["role"],
        action,
        targetType: "user",
        targetId: a.userId,
        metadata: { requestId, outcome },
      });
    } catch {
      throw new ProfileError("unavailable");
    }
  }
  return {
    async read(actor: AuthorizedActor) {
      const a = identity(actor);
      return projection(await repo.read(a), a);
    },
    async update(actor: AuthorizedActor, value: unknown, requestId: string) {
      const a = identity(actor),
        input = profileFields(value),
        result = projection(await repo.update(a, input), a);
      await record(a, "user.profile_updated", requestId);
      return result;
    },
    async password(actor: AuthorizedActor, value: unknown, requestId: string) {
      const a = identity(actor);
      if (
        !object(value) ||
        Object.keys(value).sort().join(",") !== "currentPassword,newPassword" ||
        typeof value.currentPassword !== "string" ||
        !value.currentPassword.length ||
        new TextEncoder().encode(value.currentPassword).byteLength > 1024 ||
        !validNewPassword(value.newPassword) ||
        value.currentPassword === value.newPassword
      )
        throw new ProfileError("invalid_input");
      const expected = await repo.credential(a);
      let valid: boolean, newHash: string;
      try {
        valid = await verify(value.currentPassword, expected);
      } catch {
        throw new ProfileError("unavailable");
      }
      if (!valid) {
        await record(a, "password.change_denied", requestId, "denied");
        throw new ProfileError("invalid_credentials");
      }
      try {
        newHash = await hash(value.newPassword);
      } catch {
        throw new ProfileError("unavailable");
      }
      await repo.rotate(a, expected, newHash);
      await record(a, "password.changed", requestId);
      return { requiresLogin: true as const };
    },
  };
}
export type SelfProfileService = ReturnType<typeof createSelfProfile>;
