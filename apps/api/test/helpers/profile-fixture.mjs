import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { authFixture } from "./auth-fixture.mjs";
import { createSelfProfile } from "../../dist/services/self-profile.js";
import { createJsonSelfProfile } from "../../dist/infrastructure/json/self-profile.js";
import { createPostgresSelfProfile } from "../../dist/infrastructure/postgres-self-profile.js";
import { createApp } from "../../dist/app.js";
import {
  hashPassword,
  verifyPassword,
} from "../../dist/infrastructure/passwords.js";
import { createAuthorization } from "../../dist/services/authorization.js";
export async function profileFixture(t, provider = "json") {
  const f = await authFixture(t, provider);
  for (let i = 0; i < 6; i++) await f.setUser({ mustChangePassword: false }, i);
  f.repo =
    provider === "json"
      ? createJsonSelfProfile(f.security, f.now)
      : createPostgresSelfProfile(f.pool, f.now);
  f.service = (hash = hashPassword, audit = f.record) =>
    createSelfProfile(f.repo, verifyPassword, hash, audit);
  f.profile = f.service();
  f.actor = async (i = 2, password) =>
    createAuthorization(f.auth.authenticateAccess).admit(
      (await f.login(i, password)).accessToken,
      "profile.read",
    );
  f.server = createApp({
    sessions: f.auth,
    sessionLogin: f.auth.login,
    login: async () => {
      throw Error("Unused legacy login");
    },
    selfProfile: f.profile,
    logger: () => {},
  }).listen(0, "127.0.0.1");
  await once(f.server, "listening");
  t.after(
    () =>
      new Promise((r) => {
        f.server.closeAllConnections();
        f.server.close(r);
      }),
  );
  f.url = "http://127.0.0.1:" + f.server.address().port;
  f.requestId = randomUUID;
  return f;
}
