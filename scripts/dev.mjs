import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const envFile = new URL("../.env", import.meta.url);
const localEnv = existsSync(envFile)
  ? parseEnv(readFileSync(envFile, "utf8"))
  : {};
const serverEnv = {
  NODE_ENV: "development",
  API_HOST: "127.0.0.1",
  API_PORT: "3000",
  MOCK_ERP_HOST: "127.0.0.1",
  MOCK_ERP_PORT: "3001",
  ...localEnv,
  ...process.env,
};
const apiProxyTarget =
  serverEnv.PORTAL_API_PROXY_TARGET || `http://127.0.0.1:${serverEnv.API_PORT}`;
const webRequire = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
);
const vite = join(
  dirname(webRequire.resolve("vite/package.json")),
  "bin",
  "vite.js",
);

const children = new Set();
let stopping = false;

function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  process.exitCode = exitCode;

  for (const child of children) child.kill();
}

function start(name, workspace, args, env) {
  const child = spawn(process.execPath, args, {
    cwd: fileURLToPath(new URL(`../apps/${workspace}/`, import.meta.url)),
    env,
    stdio: "inherit",
  });
  children.add(child);

  child.on("error", (error) => {
    console.error(`[${name}] ${error.message}`);
    stop(1);
  });
  child.on("exit", (code, signal) => {
    children.delete(child);
    if (stopping) return;
    console.error(
      `[${name}] exited (${signal ?? code}). Stopping the dev stack.`,
    );
    stop(code || 1);
  });
}

process.on("SIGINT", () => stop(130));
process.on("SIGTERM", () => stop(143));

const serverArgs = ["dist/index.js"];
start("Mock ERP", "mock-erp", serverArgs, serverEnv);
start("API", "api", serverArgs, {
  ...serverEnv,
  ERP_BASE_URL:
    serverEnv.ERP_BASE_URL ||
    `http://127.0.0.1:${serverEnv.MOCK_ERP_PORT}/mock-erp/v1`,
});
start("Web", "web", [vite, "--host", "127.0.0.1", ...process.argv.slice(2)], {
  ...process.env,
  PORTAL_API_PROXY_TARGET: apiProxyTarget,
});
