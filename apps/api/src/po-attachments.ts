import { PDFDocument } from "pdf-lib";
import { Router, raw } from "express";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  link,
  lstat,
  open,
  unlink,
  writeFile,
  realpath,
} from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { authorize, actorFor } from "./authorization-middleware.js";
import { draftId, DraftError } from "./services/order-drafts.js";
import {
  requirePermission,
  type AuthorizedActor,
} from "./services/authorization.js";
import type { OrderDraftRepository } from "./repositories/order-drafts.js";
import type { SessionService } from "./services/sessions.js";
import type { AuditInput } from "./repositories/audit.js";
import { HttpError, sendSuccess, requestIdFor } from "./http.js";
const limit = 5 * 1024 * 1024;
function pdf(data: Buffer) {
  if (
    !Buffer.isBuffer(data) ||
    data.length > limit ||
    !/^%PDF-(1\.[0-7]|2\.0)[\r\n]/.test(
      data.subarray(0, 10).toString("latin1"),
    ) ||
    !data.subarray(-128).toString("latin1").trimEnd().endsWith("%%EOF")
  )
    throw new DraftError("invalid_input");
}
function scan(data: Buffer) {
  return new Promise<void>((accept, reject) => {
    const child = spawn("clamscan", ["--no-summary", "-"], {
      stdio: ["pipe", "ignore", "ignore"],
      windowsHide: true,
      timeout: 30000,
    });
    child.once("error", reject);
    child.stdin.once("error", reject);
    child.once("close", (code) =>
      code === 0
        ? accept()
        : reject(new DraftError(code === 1 ? "invalid_input" : "unavailable")),
    );
    child.stdin.end(data);
  });
}
export function createAttachments(
  repo: OrderDraftRepository,
  audit: (a: AuditInput) => Promise<unknown>,
  root: string,
  inspect = scan,
) {
  return async (
    actor: AuthorizedActor,
    company: string,
    order: string,
    action: "read" | "upload" | "remove" | "status",
    requestId: string,
    data?: Buffer,
  ) => {
    requirePermission(actor, "orders.read");
    const companyId = draftId(company),
      id = draftId(order);
    if (
      ["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(actor.role)
        ? actor.companyId !== companyId
        : actor.companyId !== null
    )
      throw new DraftError("forbidden");
    const who = {
      role: actor.role,
      userId: actor.userId,
      companyId,
      sessionId: actor.sessionId,
      accessExpiresAt: actor.accessExpiresAt,
    };
    if (
      !isAbsolute(root) ||
      resolve(root) !== (await realpath(root)) ||
      !(await lstat(root)).isDirectory()
    )
      throw new DraftError("unavailable");
    const path = join(root, companyId + "-" + id + ".pdf"),
      write = action === "upload" || action === "remove";
    if (action === "upload") {
      await repo.withAttachment(who, id, true, async () => undefined);
      if (!data) throw new DraftError("invalid_input");
      pdf(data);
      await inspect(data);
      try {
        const doc = await PDFDocument.load(data, {
          throwOnInvalidObject: true,
          updateMetadata: false,
        });
        if (doc.isEncrypted || !doc.getPageCount()) throw Error();
      } catch {
        throw new DraftError("invalid_input");
      }
    }
    const result = await repo.withAttachment(who, id, write, async () => {
      const stat = await lstat(path).catch((e: NodeJS.ErrnoException) => {
        if (e.code === "ENOENT") return null;
        throw e;
      });
      if (
        stat &&
        (!stat.isFile() || stat.isSymbolicLink() || stat.size > limit)
      )
        throw new DraftError("unavailable");
      if (action === "status") return { present: !!stat };
      if (action === "upload" && data) {
        if (stat) throw new DraftError("conflict");
        const temp = join(root, randomUUID() + ".part");
        try {
          await writeFile(temp, data, { flag: "wx", mode: 0o600 });
          await link(temp, path);
        } finally {
          await unlink(temp).catch(() => undefined);
        }
        return { present: true };
      }
      if (!stat) throw new DraftError("not_found");
      if (action === "remove") {
        await unlink(path);
        return { present: false };
      }
      const handle = await open(path, "r");
      try {
        const content = await handle.readFile();
        pdf(content);
        return content;
      } finally {
        await handle.close();
      }
    });
    if (action !== "status")
      await audit({
        companyId,
        actorRole: actor.role,
        actorUserId: actor.userId,
        action: "order.attachment_" + action,
        targetType: "order",
        targetId: id,
        metadata: { orderId: id, requestId, outcome: "success" },
      });
    return result;
  };
}
export function attachmentRouter(
  sessions?: SessionService,
  service?: ReturnType<typeof createAttachments>,
) {
  const router = Router(),
    path = "/api/v1/companies/:companyId/orders/:orderId/po-attachment";
  let active = 0;
  for (const method of ["get", "put", "delete"] as const)
    router[method](
      path,
      authorize("orders.read", sessions),
      (req, res, next) => {
        if (active >= 4) {
          next(new HttpError(429, "ATTACHMENT_BUSY", "Try again later."));
          return;
        }
        active++;
        let released = false;
        const release = () => {
          if (!released) {
            released = true;
            active--;
          }
        };
        res.once("close", release);
        res.once("finish", release);
        next();
      },
      raw({ limit, inflate: false, type: "application/pdf" }),
      async (req, res, next) => {
        try {
          const status = method === "get" && req.query.status === "1";
          if (!service) {
            if (status) {
              sendSuccess(res, { enabled: false });
              return;
            }
            throw new DraftError("unavailable");
          }
          if (
            Object.keys(req.query).length !== (status ? 1 : 0) ||
            (method === "put" && !req.is("application/pdf"))
          )
            throw new DraftError("invalid_input");
          const result = await service(
            actorFor(req),
            String(req.params.companyId),
            String(req.params.orderId),
            status
              ? "status"
              : method === "get"
                ? "read"
                : method === "put"
                  ? "upload"
                  : "remove",
            requestIdFor(res),
            req.body,
          );
          res.set("Cache-Control", "no-store");
          if (Buffer.isBuffer(result)) {
            res
              .set({
                "Content-Type": "application/pdf",
                "Content-Disposition":
                  'attachment; filename="purchase-order.pdf"',
                "X-Content-Type-Options": "nosniff",
                "Content-Security-Policy": "sandbox",
              })
              .send(result);
            return;
          }
          sendSuccess(res, { enabled: true, ...result });
        } catch (e) {
          const code = e instanceof DraftError ? e.code : "unavailable";
          next(
            new HttpError(
              code === "invalid_input"
                ? 400
                : code === "not_found"
                  ? 404
                  : code === "conflict"
                    ? 409
                    : code === "forbidden"
                      ? 403
                      : 503,
              "ATTACHMENT_UNAVAILABLE",
              "Purchase order file could not be verified.",
            ),
          );
        }
      },
    );
  return router;
}
