import {
  AuthError,
  type SessionClient,
  type SessionUser,
} from "../authentication/session";
import { diagnosticsView, type Diagnostics } from "../admin-operations/api";
import {
  createApiTransport,
  object,
  safeText,
  timestamp,
  RemoteError,
  type ApiTransport,
} from "../../shared/remote";
export interface Configuration {
  observedAt: string;
  cancellation: { mode: "required_free_text"; maximumCharacters: number };
  applications: { businessCategory: "not_collected" };
  notifications: {
    delivery: "in_app";
    authoring: "built_in";
    definitions: { type: string; title: string; message: string }[];
  };
  health: Diagnostics;
}
export function configuration(v: unknown): Configuration {
  if (
    !object(v) ||
    !timestamp(v.observedAt) ||
    !object(v.cancellation) ||
    v.cancellation.mode !== "required_free_text" ||
    !Number.isSafeInteger(v.cancellation.maximumCharacters) ||
    (v.cancellation.maximumCharacters as number) < 1 ||
    (v.cancellation.maximumCharacters as number) > 10000 ||
    !object(v.applications) ||
    v.applications.businessCategory !== "not_collected" ||
    !object(v.notifications) ||
    v.notifications.delivery !== "in_app" ||
    v.notifications.authoring !== "built_in" ||
    !Array.isArray(v.notifications.definitions) ||
    v.notifications.definitions.length > 100
  )
    throw new RemoteError("unavailable");
  const definitions = v.notifications.definitions.map((d) => {
    if (
      !object(d) ||
      typeof d.type !== "string" ||
      !/^[a-z][a-z0-9_.]{0,63}$/.test(d.type) ||
      !safeText(d.title, 160) ||
      !safeText(d.message, 1000)
    )
      throw new RemoteError("unavailable");
    return { type: d.type, title: d.title, message: d.message };
  });
  if (new Set(definitions.map((d) => d.type)).size !== definitions.length)
    throw new RemoteError("unavailable");
  return {
    observedAt: v.observedAt,
    cancellation: {
      mode: "required_free_text",
      maximumCharacters: v.cancellation.maximumCharacters as number,
    },
    applications: { businessCategory: "not_collected" },
    notifications: { delivery: "in_app", authoring: "built_in", definitions },
    health: diagnosticsView(v.health),
  };
}
export class ConfigurationClient {
  private transport: ApiTransport;
  constructor(
    session: SessionClient,
    private user: SessionUser,
    transport?: ApiTransport,
  ) {
    this.transport =
      transport ??
      createApiTransport(async (p, i) => {
        try {
          return await session.request(p, i);
        } catch (e) {
          throw new RemoteError(
            e instanceof AuthError && ["session", "restricted"].includes(e.code)
              ? "session"
              : "unavailable",
          );
        }
      });
  }
  async read(signal: AbortSignal) {
    if (
      this.user.role !== "INTERNAL_ADMIN" ||
      this.user.companyId !== null ||
      this.user.mustChangePassword
    )
      throw new RemoteError("forbidden");
    return configuration(
      await this.transport(
        { path: "/api/v1/admin/configuration", method: "GET" },
        signal,
      ),
    );
  }
}
