import type { Pool, PoolClient } from "pg";
import type {
  SelfProfileRepository,
  ProfileActor,
} from "../repositories/self-profile.js";
import type { LoginCredential } from "../repositories/authentication.js";
import { ProfileError, profileFields } from "../services/self-profile.js";
import { SessionError } from "../services/session-state.js";
import { withSecurityAccount } from "./postgres-security.js";
import { lockedSession } from "./postgres-sessions.js";
import { currentProfileActor, profileView } from "./self-profile-state.js";
import { publishPostgresCredential } from "./postgres-credential-writer.js";
export function createPostgresSelfProfile(
  pool: Pool,
  now = Date.now,
): SelfProfileRepository {
  async function run<T>(
    a: ProfileActor,
    work: (c: PoolClient, u: LoginCredential) => Promise<T>,
  ): Promise<T> {
    try {
      return await withSecurityAccount(pool, a.userId, async (c, account) => {
        const session = await lockedSession(c, a.sessionId),
          user = currentProfileActor(a, account, session, now());
        const result = await work(c, user);
        currentProfileActor(a, account, session, now());
        return result;
      });
    } catch (e) {
      if (e instanceof ProfileError || e instanceof SessionError) throw e;
      throw new ProfileError("unavailable");
    }
  }
  async function view(c: PoolClient, u: LoginCredential) {
    const row = (
      await c.query<{ email: string | null; mobile: string | null }>(
        "SELECT email,mobile FROM users WHERE id=$1",
        [u.id],
      )
    ).rows[0]!;
    return profileView(u, row.email, row.mobile);
  }
  return {
    read: (a) => run(a, view),
    update: (a, value) =>
      run(a, async (c, u) => {
        const input = profileFields(value);
        if (input.version !== (await view(c, u)).version)
          throw new ProfileError("conflict");
        await c.query(
          "UPDATE users SET display_name=$1,mobile=$2,updated_at=$3 WHERE id=$4",
          [
            input.displayName,
            input.mobile,
            new Date(now()).toISOString(),
            a.userId,
          ],
        );
        return view(c, { ...u, displayName: input.displayName });
      }),
    credential: (a) => run(a, async (_c, u) => u.passwordHash),
    rotate: (a, expected, next) =>
      run(a, async (c, u) => {
        if (u.passwordHash !== expected)
          throw new SessionError("invalid_proof");
        await publishPostgresCredential(c, u, next, now());
      }),
  };
}
