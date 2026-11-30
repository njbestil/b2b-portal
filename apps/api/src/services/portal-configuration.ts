import { cancellationReasonMaximum } from "./cancellation.js";
import { businessNotificationDefinitions } from "./business-notifications.js";
import type { DiagnosticsReport } from "./diagnostics.js";
export class ConfigurationError extends Error {
  constructor() {
    super("Portal configuration is unavailable.");
    this.name = "ConfigurationError";
  }
}
/** Explicit allowlist: even an injected probe/report cannot leak private payloads. */
export function portalConfiguration(
  report: DiagnosticsReport,
  now = Date.now(),
) {
  const states = ["up", "down", "timeout", "unconfigured"];
  if (
    !report ||
    !report.storage ||
    !report.database ||
    !report.erp ||
    !["json", "postgresql"].includes(report.storage.provider) ||
    !states.includes(report.storage.status) ||
    report.database.provider !== "postgresql" ||
    typeof report.database.configured !== "boolean" ||
    !["up", "down", "timeout", "not_in_use"].includes(report.database.status) ||
    !(report.erp.provider === null || report.erp.provider === "mock") ||
    !states.includes(report.erp.status) ||
    (report.storage.provider === "json" &&
      report.database.status !== "not_in_use") ||
    (report.storage.provider === "postgresql" &&
      (!report.database.configured ||
        report.database.status === "not_in_use")) ||
    (report.erp.provider === null && report.erp.status !== "unconfigured") ||
    !Number.isFinite(now)
  )
    throw new ConfigurationError();
  return {
    observedAt: new Date(now).toISOString(),
    cancellation: {
      mode: "required_free_text" as const,
      maximumCharacters: cancellationReasonMaximum,
    },
    applications: { businessCategory: "not_collected" as const },
    notifications: {
      delivery: "in_app" as const,
      authoring: "built_in" as const,
      definitions: businessNotificationDefinitions(),
    },
    health: {
      storage: {
        provider: report.storage.provider,
        status: report.storage.status,
      },
      database: {
        provider: "postgresql" as const,
        configured: report.database.configured,
        status: report.database.status,
      },
      erp: { provider: report.erp.provider, status: report.erp.status },
    },
  };
}
export type PortalConfiguration = ReturnType<typeof portalConfiguration>;
