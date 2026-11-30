import { once } from "node:events";
import { authFixture } from "./auth-fixture.mjs";
import { createDiagnostics } from "../../dist/services/diagnostics.js";
import { createApp } from "../../dist/app.js";
export async function configurationFixture(t, provider = "json") {
  const f = await authFixture(t, provider);
  for (let i = 0; i < 6; i++) await f.setUser({ mustChangePassword: false }, i);
  f.beforeProbe = async () => {};
  f.healthy = true;
  f.sources = {
    storage: {
      provider,
      probe: async () => {
        await f.beforeProbe();
        if (provider === "json") {
          await f.security.store.read("users");
          await f.security.store.read("orders");
        } else await f.pool.query("SELECT id FROM users LIMIT 0");
        return f.healthy;
      },
    },
    database: {
      configured: provider === "postgresql",
      ...(provider === "postgresql"
        ? {
            probe: async () => {
              await f.pool.query("SELECT 1");
              return true;
            },
          }
        : {}),
    },
    erp: { provider: null },
  };
  f.diagnostics = createDiagnostics(f.sources, 1000, f.now);
  f.server = createApp({
    sessions: f.auth,
    sessionLogin: f.auth.login,
    login: async () => {
      throw Error("Unused legacy login");
    },
    diagnostics: f.diagnostics,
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
  return f;
}
