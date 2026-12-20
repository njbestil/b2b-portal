import { deliveryRequest } from "../services/delivery-request.js";
import {
  addDecimals,
  compareDecimals,
  submissionDecimal,
} from "../services/submission-decimal.js";
import { createHash, randomUUID } from "node:crypto";
import { checkedConfirmation } from "../services/confirmation-record.js";
import { sqlConfirmation } from "./postgres-customer-confirmations.js";
import type { OrderSnapshot } from "../repositories/order-snapshots.js";
import type { Pool, PoolClient } from "pg";
import type { CatalogSource } from "../repositories/catalog-sync.js";
import type { LoginCredential } from "../repositories/authentication.js";
import type { DraftActor } from "../repositories/order-drafts.js";
import {
  requirePermission,
  type AuthorizedActor,
} from "../services/authorization.js";
import {
  checkedCommercialTerms,
  commercialDifferences,
} from "../services/draft-commercial.js";
import { checkedDraftItems } from "../services/draft-quantities.js";
import { DraftError, draftId } from "../services/order-drafts.js";
import { createOrderSnapshot } from "../services/order-snapshot.js";
import { checkedAudit } from "../services/audit.js";
import { validateSubmission } from "../services/submission-validation.js";
import { canonicalDraft, draftActor } from "./order-draft-state.js";
import { lockedSession } from "./postgres-sessions.js";
import {
  SubmissionKeyConflict,
  submissionKeyHash,
  submitIdempotently,
} from "./postgres-submission-idempotency.js";
import { createPostgresSubmissionDispatch } from "./postgres-submission-dispatch.js";
import type {
  MockSubmissionRequest,
  MockSubmissionResult,
} from "./mock-submission-adapter.js";

type Quote = {
  confirmationId: string;
  token: string;
  currency: string;
  total: string;
  items: OrderSnapshot["items"];
  delivery: OrderSnapshot["delivery"];
};
class DirectPreview extends Error {
  constructor(
    readonly quote: Omit<Quote, "confirmationId"> & {
      version: string;
      priceChanged: boolean;
    },
  ) {
    super("Direct order review");
  }
}
class Preview extends Error {
  constructor(readonly quote: Quote) {
    super("Submission preview");
  }
}
function quoteFor(snapshot: OrderSnapshot, confirmationId: string): Quote {
  return {
    confirmationId,
    token:
      "assisted-" +
      createHash("sha256")
        .update(
          JSON.stringify({ ...snapshot, submittedAt: null, confirmationId }),
        )
        .digest("hex"),
    currency: snapshot.currency,
    total: snapshot.total,
    items: snapshot.items,
    delivery: snapshot.delivery,
  };
}
export function createPostgresOrderSubmission(
  pool: Pool,
  source: CatalogSource,
  minimum: { amount: string; currency: string },
  gateway: {
    send(request: MockSubmissionRequest): Promise<MockSubmissionResult>;
  },
  supportsDelivery: () => Promise<boolean> = async () => false,
) {
  const dispatch = createPostgresSubmissionDispatch(pool, gateway);
  async function execute(
    actor: AuthorizedActor,
    rawId: unknown,
    key: unknown,
    input: unknown,
    preview = false,
    adminCompany?: unknown,
  ) {
    const admin = adminCompany !== undefined;
    requirePermission(
      actor,
      admin ? "admin-drafts.manage" : "order-drafts.manage",
    );
    if (
      admin
        ? actor.role !== "INTERNAL_ADMIN"
        : actor.role !== "CUSTOMER_ADMIN" && actor.role !== "CUSTOMER_USER"
    )
      throw new DraftError("forbidden");
    if (actor.role === "SALES_STAFF") throw new DraftError("forbidden");
    const who: DraftActor & {
      role: "INTERNAL_ADMIN" | "CUSTOMER_ADMIN" | "CUSTOMER_USER";
    } = {
      userId: actor.userId,
      sessionId: actor.sessionId,
      role: actor.role,
      companyId: draftId(admin ? adminCompany : actor.companyId),
      accessExpiresAt: actor.accessExpiresAt,
    };
    const id = draftId(rawId);
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new DraftError("invalid_input");
    const { deliveryRequest: rawDelivery, ...rest } = input as Record<
      string,
      unknown
    >;
    const requested =
      rawDelivery === undefined ? undefined : deliveryRequest(rawDelivery);
    const body = rest as {
      version?: unknown;
      confirmationId?: unknown;
      quoteToken?: unknown;
    };
    const assisted = Object.hasOwn(body, "confirmationId");
    const directQuote = !assisted && Object.hasOwn(body, "quoteToken");
    if ((admin || (requested && !assisted)) && !directQuote)
      throw new DraftError("invalid_input");
    const confirmationId = assisted ? draftId(body.confirmationId) : undefined;
    if (
      typeof key !== "string" ||
      !/^[\x21-\x7e]{1,128}$/.test(key) ||
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      (assisted
        ? Object.keys(body).sort().join(",") !== "confirmationId,quoteToken" ||
          typeof body.quoteToken !== "string" ||
          (!preview && !/^assisted-[a-f0-9]{64}$/.test(body.quoteToken))
        : (directQuote
            ? Object.keys(body).sort().join(",") !== "quoteToken,version" ||
              typeof body.quoteToken !== "string" ||
              (!preview && !/^direct-[a-f0-9]{64}$/.test(body.quoteToken))
            : Object.keys(body).join(",") !== "version") ||
          typeof body.version !== "string" ||
          !/^draft-[\da-f]{64}$/.test(body.version))
    )
      throw new DraftError("invalid_input");
    const version = (input as { version: string }).version;
    const submissionKey = assisted ? "assisted:" + confirmationId : key;
    let catalog: Awaited<ReturnType<CatalogSource["readSnapshot"]>> | null =
      null;
    try {
      const keyHash = submissionKeyHash(submissionKey, assisted);
      const prior = await pool.query(
        "SELECT 1 FROM submission_idempotency WHERE key_hash=$1 AND company_id=$2 AND user_id=$3 AND order_id=$4",
        [keyHash, who.companyId, who.userId, id],
      );
      if (
        requested &&
        (preview || !prior.rowCount) &&
        !(await supportsDelivery())
      )
        throw new DraftError("unavailable");
      if (preview || !prior.rowCount)
        catalog = await source.readSnapshot(
          new AbortController().signal,
          admin,
        );
    } catch {
      throw new DraftError("unavailable");
    }
    async function authorize(client: PoolClient) {
      const company = (
        await client.query(
          "SELECT status FROM companies WHERE id=$1 FOR UPDATE",
          [who.companyId],
        )
      ).rows[0];
      const user = (
        await client.query<LoginCredential>(
          'SELECT id,company_id AS "companyId",display_name AS "displayName",role,status,password_hash AS "passwordHash",must_change_password AS "mustChangePassword" FROM users WHERE id=$1 FOR UPDATE',
          [who.userId],
        )
      ).rows[0];
      if (admin) {
        if (company?.status !== "ACTIVE") throw new DraftError("forbidden");
        const owned = await client.query(
          "SELECT id FROM orders WHERE id=$1 AND company_id=$2 AND coalesce(draft_owner_id,created_by_user_id)=$3 AND (draft_owner_id=$3 OR (creation_origin->>'actorRole'='INTERNAL_ADMIN' AND creation_origin->>'source' IN ('PHONE','WHATSAPP','EMAIL','WALK_IN','PURCHASE_ORDER','INTERNAL','OTHER'))) FOR UPDATE",
          [id, who.companyId, who.userId],
        );
        if (!owned.rowCount) throw new DraftError("not_found");
      }
      const session = await lockedSession(client, who.sessionId);
      draftActor(
        who,
        user
          ? {
              ...user,
              companyStatus:
                user.companyId === who.companyId
                  ? (company?.status ?? null)
                  : null,
            }
          : null,
        session,
        Date.now(),
      );
      if (assisted) {
        const order = (
          await client.query(
            "SELECT coalesce(draft_owner_id,created_by_user_id) AS creator,order_status AS status FROM orders WHERE id=$1 AND company_id=$2 FOR UPDATE",
            [id, who.companyId],
          )
        ).rows[0];
        if (!order) throw new DraftError("not_found");
        if (preview && order.status !== "PENDING_CUSTOMER_CONFIRMATION")
          throw new DraftError("conflict");
        const raw = (
          await client.query(
            'SELECT id,company_id AS "companyId",order_id AS "orderId",customer_user_id AS "customerUserId",status,created_at AS "createdAt",request_fingerprint AS fingerprint,decided_by_user_id AS "decidedByUserId",decided_at AS "decidedAt",reason FROM order_confirmations WHERE order_id=$1 AND company_id=$2 FOR UPDATE',
            [id, who.companyId],
          )
        ).rows[0];
        if (!raw) throw new DraftError("not_found");
        const confirmation = checkedConfirmation(sqlConfirmation(raw));
        if (
          confirmation.id !== confirmationId ||
          confirmation.status !== "CONFIRMED" ||
          confirmation.decidedByUserId !== who.userId ||
          (who.role !== "CUSTOMER_ADMIN" &&
            confirmation.customerUserId !== who.userId)
        )
          throw new DraftError("conflict");
        const creator = (
          await client.query(
            "SELECT role,status,company_id FROM users WHERE id=$1 FOR SHARE",
            [order.creator],
          )
        ).rows[0];
        const assignments = (
          await client.query(
            "SELECT sales_staff_user_id AS staff,created_at AS created FROM customer_sales_assignments WHERE company_id=$1 AND active AND is_primary AND ended_at IS NULL FOR SHARE",
            [who.companyId],
          )
        ).rows;
        if (
          !creator ||
          (creator.role !== "INTERNAL_ADMIN" &&
            creator.role !== "SALES_STAFF") ||
          creator.status !== "ACTIVE" ||
          creator.company_id !== null ||
          (creator.role === "SALES_STAFF" &&
            (assignments.length !== 1 ||
              assignments[0].staff !== order.creator ||
              assignments[0].created.getTime() > Date.now()))
        )
          throw new DraftError("forbidden");
      }
    }
    try {
      await submitIdempotently(
        pool,
        {
          key: submissionKey,
          ...(confirmationId ? { confirmationId } : {}),
          companyId: who.companyId,
          userId: who.userId,
          orderId: id,
          canonicalRequest: JSON.stringify({
            schemaVersion: 1,
            ...(requested ? { deliveryRequest: requested } : {}),
            orderId: id,
            ...(assisted
              ? { confirmationId, quoteToken: body.quoteToken }
              : directQuote
                ? { version, quoteToken: body.quoteToken }
                : { version }),
          }),
        },
        authorize,
        async (client, outboundReference) => {
          if (!catalog) throw new DraftError("unavailable");
          const row = (
            await client.query(
              `SELECT id,company_id AS "companyId",coalesce(draft_owner_id,created_by_user_id) AS "createdByUserId",order_number AS "orderNumber",created_at AS "createdAt",updated_at AS "updatedAt",order_status AS status,integration_status AS "integrationStatus",delivery_address_id AS "deliveryAddressId",draft_commercial_baseline AS baseline,order_snapshot,submitted_at,erp_order_reference,idempotency_key FROM orders WHERE id=$1 AND company_id=$2 AND ($3::uuid IS NULL OR coalesce(draft_owner_id,created_by_user_id)=$3) FOR UPDATE`,
              [id, who.companyId, assisted ? null : who.userId],
            )
          ).rows[0];
          if (!row) throw new DraftError("not_found");
          if (
            row.order_snapshot !== null ||
            row.submitted_at !== null ||
            row.erp_order_reference !== null ||
            row.idempotency_key !== null
          )
            throw new DraftError("conflict");
          if (
            assisted &&
            (row.status !== "PENDING_CUSTOMER_CONFIRMATION" ||
              row.integrationStatus !== "NOT_SENT")
          )
            throw new DraftError("conflict");
          const draft = canonicalDraft({
            ...row,
            ...(assisted ? { status: "DRAFT" } : {}),
            createdAt: row.createdAt.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
          });
          if (
            (!assisted && draft.version !== version) ||
            !draft.deliveryAddressId
          )
            throw new DraftError("conflict");
          const company = (
            await client.query(
              "SELECT erp_customer_reference AS reference FROM companies WHERE id=$1",
              [who.companyId],
            )
          ).rows[0];
          const user = (
            await client.query(
              'SELECT display_name AS "displayName" FROM users WHERE id=$1',
              [who.userId],
            )
          ).rows[0];
          const delivery = (
            await client.query(
              `SELECT id,company_id AS "companyId",label,address->>'line1' AS line1,address->>'contactName' AS "contactName",address->>'contactPhone' AS "contactPhone" FROM delivery_addresses WHERE id=$1 AND company_id=$2 AND active FOR SHARE`,
              [draft.deliveryAddressId, who.companyId],
            )
          ).rows[0];
          if (!company?.reference || !delivery || !user)
            throw new DraftError("conflict");
          const lines = checkedDraftItems(
            (
              await client.query(
                'SELECT id,product_id AS "productId",quantity::text FROM order_items WHERE order_id=$1 AND company_id=$2 ORDER BY id FOR UPDATE',
                [id, who.companyId],
              )
            ).rows,
          );
          const refs = (
            await client.query(
              "SELECT id,erp_product_reference AS reference FROM products WHERE id=ANY($1::uuid[]) FOR SHARE",
              [lines.map((line) => line.productId)],
            )
          ).rows;
          const at = Date.now();
          const terms: {
            itemId: string;
            productId: string;
            quantity: string;
            amount: string;
            currency: string;
          }[] = [];
          const resolved = lines.map((line) => {
            const reference = refs.find(
              (r) => r.id === line.productId,
            )?.reference;
            const product = catalog.products.find(
              (p) => p.reference === reference && p.active,
            );
            const eligible = catalog.access.some(
              (a) =>
                a.customerReference === company.reference &&
                a.productReference === reference &&
                a.eligible,
            );
            if (!product || !eligible)
              return { line, reference, product: null, price: null };
            const prices = catalog.prices.filter(
              (p) =>
                p.productReference === reference &&
                (p.price.validFrom === null ||
                  Date.parse(p.price.validFrom) <= at) &&
                (p.price.validTo === null || at < Date.parse(p.price.validTo)),
            );
            const price =
              prices.find((p) => p.customerReference === company.reference)
                ?.price ??
              prices.find((p) => p.customerReference === null)?.price ??
              null;
            if (price)
              terms.push({
                itemId: line.id,
                productId: line.productId,
                quantity: line.quantity,
                amount: price.amount,
                currency: price.currency,
              });
            return { line, reference, product, price };
          });
          const issues = validateSubmission({
            minimum,
            accountEligible: catalog.customers.some(
              (c) => c.reference === company.reference && c.active,
            ),
            addressEligible: true,
            lines: resolved.map(({ line, product, price }) => ({
              id: line.id,
              quantity: line.quantity,
              product: product
                ? {
                    sellingUom: product.sellingUom,
                    minimumOrderQuantity: product.minimumOrderQuantity,
                    availableQuantity:
                      product.metadata?.availableQuantity ?? null,
                    price,
                  }
                : null,
            })),
          });
          const checked = checkedCommercialTerms(terms);
          if (
            issues.length ||
            checked.length !== lines.length ||
            !checked.length ||
            (!assisted &&
              !directQuote &&
              commercialDifferences(
                row.baseline === null
                  ? null
                  : checkedCommercialTerms(row.baseline),
                checked,
              ).length) ||
            resolved.some(
              (r) =>
                !r.product ||
                !r.price ||
                !r.reference ||
                !["Piece", "Pack", "Carton", "Case", "Bag", "KG"].includes(
                  r.product.sellingUom,
                ),
            )
          )
            throw new DraftError("conflict");
          const submittedAt = new Date().toISOString();
          const snapshot = createOrderSnapshot({
            orderId: id,
            companyId: who.companyId,
            submittedAt,
            submittedBy: {
              id: who.userId,
              companyId: who.companyId,
              displayName: user.displayName,
              role: who.role,
            },
            delivery: {
              ...delivery,
              ...(requested
                ? { request: deliveryRequest(requested, new Date(submittedAt)) }
                : {}),
            },
            items: resolved.map(({ line, product, price }) => ({
              itemId: line.id,
              productId: line.productId,
              sku: product!.sku,
              name: product!.name,
              sellingUom: product!.sellingUom,
              minimumOrderQuantity: product!.minimumOrderQuantity,
              quantity: line.quantity,
              unitPrice: price!.amount,
              currency: price!.currency,
            })),
          });
          if (admin) {
            const matches = catalog.credit?.filter(
              (row) => row.customerId === company.reference,
            );
            if (matches?.length !== 1) throw new DraftError("unavailable");
            const credit = matches[0]!;
            if (
              credit.status !== "clear" ||
              credit.currency !== snapshot.currency ||
              compareDecimals(
                addDecimals(
                  submissionDecimal(credit.outstandingBalance),
                  submissionDecimal(snapshot.total),
                ),
                submissionDecimal(credit.creditLimit),
              ) > 0
            )
              throw new DraftError("conflict");
          }
          if (directQuote) {
            const token =
              "direct-" +
              createHash("sha256")
                .update(
                  JSON.stringify({
                    version,
                    snapshot: { ...snapshot, submittedAt: null },
                  }),
                )
                .digest("hex");
            if (preview)
              throw new DirectPreview({
                version,
                token,
                currency: snapshot.currency,
                total: snapshot.total,
                items: snapshot.items,
                delivery: snapshot.delivery,
                priceChanged:
                  row.baseline !== null &&
                  commercialDifferences(
                    checkedCommercialTerms(row.baseline),
                    checked,
                  ).some((x) => x.code === "PRICE_CHANGED"),
              });
            if (body.quoteToken !== token) throw new DraftError("conflict");
          }
          if (confirmationId) {
            const quote = quoteFor(snapshot, confirmationId);
            if (preview) throw new Preview(quote);
            if (body.quoteToken !== quote.token)
              throw new DraftError("conflict");
          }
          const payload: MockSubmissionRequest = {
            externalRequestReference: outboundReference,
            ...(requested ? { deliveryRequest: requested } : {}),
            portalOrderId: id,
            customerId: company.reference,
            items: resolved.map(({ line, reference, product, price }) => ({
              productId: reference,
              quantity: line.quantity,
              sellingUom: product!.sellingUom,
              unitPrice: price!.amount,
              currency: price!.currency,
              snapshot: { sku: product!.sku, name: product!.name },
            })),
          };
          if (Buffer.byteLength(JSON.stringify(payload)) > 32768)
            throw new DraftError("unavailable");
          await client.query(
            `INSERT INTO integration_transactions(id,company_id,order_id,operation,idempotency_key,status,request_payload) VALUES($1,$2,$3,'ORDER_SUBMISSION',$4,'PENDING',$5::jsonb)`,
            [
              randomUUID(),
              who.companyId,
              id,
              outboundReference,
              JSON.stringify(payload),
            ],
          );
          const audit = checkedAudit({
            id: randomUUID(),
            companyId: who.companyId,
            actorUserId: who.userId,
            actorRole: who.role,
            action: "order.submitted",
            targetType: "order",
            targetId: id,
            metadata: { orderId: id, outcome: "success" },
            createdAt: submittedAt,
          });
          await client.query(
            "INSERT INTO audit_logs(id,company_id,actor_user_id,actor_role,action,target_type,target_id,metadata,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)",
            [
              audit.id,
              audit.companyId,
              audit.actorUserId,
              audit.actorRole,
              audit.action,
              audit.targetType,
              audit.targetId,
              JSON.stringify(audit.metadata),
              audit.createdAt,
            ],
          );
          if (admin)
            await client.query(
              `INSERT INTO notifications(id,user_id,type,title,message,target_type,target_id,created_at)
 SELECT gen_random_uuid(),id,'order.submitted','Order submitted','An administrator submitted an order for your company. Open Orders to review its status.','order',$1,$2 FROM users WHERE company_id=$3 AND status='ACTIVE' AND role='CUSTOMER_ADMIN'`,
              [id, submittedAt, who.companyId],
            );
          await client.query(
            "UPDATE orders SET order_status='SUBMITTED',integration_status='PENDING',submitted_at=$1,updated_at=$1 WHERE id=$2 AND company_id=$3",
            [submittedAt, id, who.companyId],
          );
          return snapshot;
        },
      );
      await dispatch(who.companyId, id);
      return { orderId: id };
    } catch (error) {
      if (error instanceof Preview || error instanceof DirectPreview)
        throw error;
      if (error instanceof SubmissionKeyConflict)
        throw new DraftError("conflict");
      if (error instanceof DraftError) throw error;
      throw new DraftError("unavailable");
    }
  }
  return Object.assign(
    (actor: AuthorizedActor, id: unknown, key: unknown, input: unknown) =>
      execute(actor, id, key, input),
    {
      supportsDelivery,
      async adminSubmit(
        actor: AuthorizedActor,
        company: unknown,
        id: unknown,
        key: unknown,
        body: unknown,
      ) {
        if (
          !body ||
          typeof body !== "object" ||
          !("confirmed" in body) ||
          body.confirmed !== true
        )
          throw new DraftError("invalid_input");
        const request = Object.fromEntries(
          Object.entries(body).filter(([name]) => name !== "confirmed"),
        );
        return execute(actor, id, key, request, false, draftId(company));
      },
      async directQuote(
        actor: AuthorizedActor,
        id: unknown,
        version: unknown,
        adminCompany?: unknown,
        request?: unknown,
      ) {
        try {
          await execute(
            actor,
            id,
            randomUUID(),
            { version, quoteToken: "preview", deliveryRequest: request },
            true,
            adminCompany,
          );
        } catch (error) {
          if (error instanceof DirectPreview) return error.quote;
          throw error;
        }
        throw new DraftError("conflict");
      },
      async quote(
        actor: AuthorizedActor,
        id: unknown,
        confirmationId: unknown,
        request?: unknown,
      ): Promise<Quote> {
        try {
          await execute(
            actor,
            id,
            "preview",
            { confirmationId, quoteToken: "preview", deliveryRequest: request },
            true,
          );
        } catch (error) {
          if (error instanceof Preview) return error.quote;
          throw error;
        }
        throw new DraftError("conflict");
      },
    },
  );
}
export type OrderSubmission = ReturnType<typeof createPostgresOrderSubmission>;
