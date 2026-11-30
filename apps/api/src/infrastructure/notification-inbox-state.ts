import type { InboxActor } from "../repositories/notification-inbox.js";
import type { LoginCredential } from "../repositories/authentication.js";
import type { SessionRecord } from "../repositories/sessions.js";
import { eligible, SessionError } from "../services/session-state.js";
import { bound } from "./session-crypto.js";
export function inboxActor(
  identity: InboxActor,
  account: LoginCredential | null,
  session: SessionRecord | null,
  now: number,
) {
  const user = eligible(account);
  if (
    user.id !== identity.userId ||
    user.role !== identity.role ||
    user.companyId !== identity.companyId ||
    user.mustChangePassword
  )
    throw new SessionError("restricted");
  if (
    !Number.isFinite(Date.parse(identity.accessExpiresAt)) ||
    now >= Date.parse(identity.accessExpiresAt)
  )
    throw new SessionError("invalid_proof");
  bound(session, user, now);
}
