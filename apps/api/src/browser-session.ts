import type { Request, Response } from "express";
import type { SessionTokenResult } from "@b2b-portal/contracts";
import { HttpError } from "./http.js";
import { SessionError } from "./services/session-state.js";

export interface BrowserSessionOptions {
  /** Explicit local development only; production always uses Secure cookies. */
  readonly allowInsecureLoopback?: boolean;
}
const cookieName = "b2b_refresh";
const loopback = (host: string) =>
  ["localhost", "127.0.0.1", "[::1]"].includes(host);

/** Custom non-simple header + JSON + no CORS; verify Origin/Fetch Metadata when present. */
export function browserSession(request: Request): boolean {
  const mode = request.get("X-Portal-Session");
  if (mode === undefined) return false;
  const origin = request.get("Origin"),
    site = request.get("Sec-Fetch-Site");
  let validOrigin = true;
  if (origin !== undefined) {
    try {
      const url = new URL(origin);
      validOrigin =
        url.origin === origin &&
        url.host === request.get("host") &&
        (url.protocol === "https:" ||
          (url.protocol === "http:" && loopback(url.hostname)));
    } catch {
      validOrigin = false;
    }
  }
  if (
    mode !== "browser" ||
    !validOrigin ||
    (site !== undefined && site !== "same-origin" && site !== "none")
  )
    throw new HttpError(
      403,
      "INVALID_BROWSER_ORIGIN",
      "Authentication must use the portal origin.",
    );
  return true;
}
function cookieOptions(request: Request, options: BrowserSessionOptions) {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: !(
      options.allowInsecureLoopback &&
      !request.secure &&
      loopback(request.hostname)
    ),
    path: "/api/v1/auth",
  };
}
export function clearBrowserSession(
  request: Request,
  response: Response,
  options: BrowserSessionOptions,
) {
  response.clearCookie(cookieName, cookieOptions(request, options));
}
export function browserRefreshProof(request: Request): {
  refreshToken: string;
} {
  const body: unknown = request.body;
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).length
  )
    throw new SessionError("invalid_input");
  const header = request.get("Cookie") ?? "";
  const values = header
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(cookieName + "="));
  const value = values[0]?.slice(cookieName.length + 1);
  if (
    header.length > 8192 ||
    values.length !== 1 ||
    !value ||
    !/^[A-Za-z0-9_.-]{1,512}$/.test(value)
  )
    throw new SessionError("invalid_proof");
  return { refreshToken: value };
}
export function browserTokenResult(
  request: Request,
  response: Response,
  result: SessionTokenResult,
  options: BrowserSessionOptions,
) {
  const { refreshToken, ...publicResult } = result;
  response.cookie(cookieName, refreshToken, {
    ...cookieOptions(request, options),
    expires: new Date(result.refreshExpiresAt),
  });
  return publicResult;
}
