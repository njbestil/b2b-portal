import type { AuditRecord, AuditRole } from "./audit.js";
export interface AuditQuery {
  offset: number;
  limit: number;
  actorUserId?: string;
  companyId?: string;
  targetId?: string;
  actorRole?: AuditRole;
  action?: string;
  targetType?: string;
  from?: string;
  to?: string;
}
export interface AuditQueryActor {
  userId: string;
  sessionId: string;
  accessExpiresAt: string;
}
/** Separate read capability. Never grants modification of audit records. */
export interface AuditQueryRepository {
  list(
    actor: AuditQueryActor,
    query: AuditQuery,
  ): Promise<{ items: AuditRecord[]; total: number }>;
}
