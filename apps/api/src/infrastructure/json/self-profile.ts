import type {
  SelfProfileRepository,
  ProfileActor,
} from "../../repositories/self-profile.js";
import { ProfileError, profileFields } from "../../services/self-profile.js";
import { SessionError } from "../../services/session-state.js";
import { currentProfileActor, profileView } from "../self-profile-state.js";
import { readJsonSecurityAccount } from "./security-account.js";
import { createJsonSessionFile } from "./session-file.js";
import { publishJsonCredential } from "./credential-writer.js";
import type { JsonSecurityCoordinator } from "./security.js";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
export function createJsonSelfProfile(
  security: JsonSecurityCoordinator,
  now = Date.now,
): SelfProfileRepository {
  const sessions = createJsonSessionFile(security.directory);
  const run = <T>(work: () => Promise<T>) =>
    security.run(async () => {
      try {
        return await work();
      } catch (e) {
        if (e instanceof SessionError || e instanceof ProfileError) throw e;
        throw new ProfileError("unavailable");
      }
    });
  async function state(a: ProfileActor) {
    try {
      await lstat(join(security.directory, "application_intent.json"));
      throw new ProfileError("unavailable");
    } catch (e) {
      if (!(e instanceof Error && "code" in e && e.code === "ENOENT")) throw e;
    }
    const rows = await sessions.read(),
      user = currentProfileActor(
        a,
        await readJsonSecurityAccount(security, a.userId),
        rows.find((s) => s.id === a.sessionId) ?? null,
        now(),
      );
    const users = await security.store.read("users"),
      row = users.find((u) => u.id === a.userId)!;
    return {
      user,
      users,
      view: profileView(user, row.email ?? null, row.mobile ?? null),
    };
  }
  return {
    read: (a) =>
      run(async () => {
        const current = await state(a);
        await state(a);
        return current.view;
      }),
    update: (a, value) =>
      run(async () => {
        const input = profileFields(value),
          current = await state(a);
        if (input.version !== current.view.version)
          throw new ProfileError("conflict");
        await state(a);
        await security.store.replace(
          "users",
          current.users.map((u) =>
            u.id === a.userId
              ? {
                  ...u,
                  displayName: input.displayName,
                  ...(input.mobile === null
                    ? { mobile: undefined }
                    : { mobile: input.mobile }),
                }
              : u,
          ),
        );
        return (await state(a)).view;
      }),
    credential: (a) => run(async () => (await state(a)).user.passwordHash),
    rotate: (a, expected, next) =>
      run(async () => {
        const { user } = await state(a);
        if (user.passwordHash !== expected)
          throw new SessionError("invalid_proof");
        await publishJsonCredential(security, user, next, now(), sessions);
      }),
  };
}
