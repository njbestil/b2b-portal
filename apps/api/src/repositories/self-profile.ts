import type { LoginPrincipal } from "./authentication.js";
export interface ProfileActor {
  userId: string;
  sessionId: string;
  role: string;
  companyId: string | null;
  accessExpiresAt: string;
}
export interface SelfProfile extends LoginPrincipal {
  email: string | null;
  mobile: string | null;
  status: "ACTIVE";
  version: string;
}
export interface ProfileFields {
  displayName: string;
  mobile: string | null;
  version: string;
}
/** Private current-credential snapshot is never returned to HTTP. */
export interface SelfProfileRepository {
  read(actor: ProfileActor): Promise<SelfProfile>;
  update(actor: ProfileActor, fields: ProfileFields): Promise<SelfProfile>;
  credential(actor: ProfileActor): Promise<string>;
  rotate(
    actor: ProfileActor,
    expectedHash: string,
    newHash: string,
  ): Promise<void>;
}
