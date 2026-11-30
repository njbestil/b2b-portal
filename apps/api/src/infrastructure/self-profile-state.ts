import { createHash } from "node:crypto";
import type {
  ProfileActor,
  SelfProfile,
} from "../repositories/self-profile.js";
import type { LoginCredential } from "../repositories/authentication.js";
import type { SessionRecord } from "../repositories/sessions.js";
import { eligible, SessionError } from "../services/session-state.js";
import { bound } from "./session-crypto.js";
export function currentProfileActor(
  a: ProfileActor,
  account: LoginCredential | null,
  session: SessionRecord | null,
  now: number,
) {
  const user = eligible(account);
  if (
    user.id !== a.userId ||
    user.role !== a.role ||
    user.companyId !== a.companyId ||
    user.mustChangePassword
  )
    throw new SessionError("restricted");
  if (
    !Number.isFinite(Date.parse(a.accessExpiresAt)) ||
    now >= Date.parse(a.accessExpiresAt)
  )
    throw new SessionError("invalid_proof");
  bound(session, user, now);
  return user;
}
export function profileView(
  user: LoginCredential,
  email: string | null,
  mobile: string | null,
): SelfProfile {
  const fields = {
    id: user.id,
    companyId: user.companyId,
    displayName: user.displayName,
    email,
    mobile,
    role: user.role,
    status: "ACTIVE" as const,
    mustChangePassword: false as const,
  };
  return {
    ...fields,
    version: createHash("sha256").update(JSON.stringify(fields)).digest("hex"),
  };
}
