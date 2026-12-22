import { confirmedOrderApproverSql } from "./confirmed-order-owner.js";
import type { Pool, QueryResultRow } from "pg";
import type { RepositoryPorts } from "../repositories/index.js";
import type { CompanyProfile } from "../repositories/companies.js";
import type { CustomerUserProfile } from "../repositories/users.js";
import type { CatalogProduct } from "../repositories/catalog.js";
import type { OrderSummary } from "../repositories/orders.js";
import type {
  CompanyScope,
  Page,
  PageRequest,
} from "../repositories/common.js";
import { checkedScope, checkedPage } from "../services/query-input.js";
import { checkedCatalogFilters } from "../services/catalog-filters.js";

export class PostgresStorageError extends Error {
  constructor() {
    super("PostgreSQL storage operation failed.");
    this.name = "PostgresStorageError";
  }
}

const companySql = `SELECT id, legal_name AS "legalName", trade_name AS "tradeName",
  status, erp_customer_reference AS "erpCustomerReference" FROM companies WHERE id=$1`;
const userSql = `SELECT id, company_id AS "companyId", display_name AS "displayName", role, status
  FROM users WHERE company_id=$1 AND role IN ('CUSTOMER_ADMIN','CUSTOMER_USER')`;
const orderSql = `SELECT id, company_id AS "companyId", order_number AS "orderNumber",
  created_by_user_id AS "createdByUserId", created_at AS "createdAt",
  order_status AS status, integration_status AS "integrationStatus" FROM orders WHERE company_id=$1 AND (order_status<>'DRAFT' OR draft_owner_id IS NULL)`;
const catalogSql = `SELECT p.id, p.sku, p.name, p.selling_uom AS "sellingUom",
  p.category,p.brand,p.available_quantity::text AS "availableQuantity",
  p.minimum_order_quantity::text AS "minimumOrderQuantity",
  CASE WHEN cp.id IS NOT NULL THEN cp.amount
    WHEN (p.price_valid_from IS NULL OR p.price_valid_from <= $2::timestamptz)
      AND (p.price_valid_to IS NULL OR p.price_valid_to > $2::timestamptz)
    THEN p.default_price ELSE NULL END::text AS "priceAmount",
  CASE WHEN cp.id IS NOT NULL THEN cp.currency
    WHEN (p.price_valid_from IS NULL OR p.price_valid_from <= $2::timestamptz)
      AND (p.price_valid_to IS NULL OR p.price_valid_to > $2::timestamptz)
    THEN p.currency ELSE NULL END AS "priceCurrency"
  FROM products p JOIN customer_product_access a ON a.product_id=p.id AND a.company_id=$1 AND a.eligible
  LEFT JOIN customer_product_prices cp ON cp.product_id=p.id AND cp.company_id=$1
    AND (cp.valid_from IS NULL OR cp.valid_from <= $2::timestamptz)
    AND (cp.valid_to IS NULL OR cp.valid_to > $2::timestamptz)
  WHERE p.active`;

/** Compile the current read projections without fetching commercial/user data. */
export const postgresReadinessSql = `SELECT c.id, c.legal_name, c.trade_name, c.status, c.erp_customer_reference,
  u.id, u.company_id, u.display_name, u.role, u.status,
  p.id, p.sku, p.name, p.selling_uom, p.minimum_order_quantity, p.active,
  p.default_price, p.currency, p.price_valid_from, p.price_valid_to,
  a.company_id, a.product_id, a.eligible,
  cp.id, cp.company_id, cp.product_id, cp.amount, cp.currency, cp.valid_from, cp.valid_to,
  o.id, o.company_id, o.order_number, o.created_by_user_id, o.created_at, o.order_status, o.integration_status, o.draft_commercial_baseline
  FROM companies c, users u, products p, customer_product_access a, customer_product_prices cp, orders o LIMIT 0`;

type RawCatalog = Omit<CatalogProduct, "price"> & {
  category: string | null;
  brand: string | null;
  availableQuantity: string | null;
  priceAmount: string | null;
  priceCurrency: string | null;
};
const catalogProduct = (row: RawCatalog): CatalogProduct => ({
  ...(row.category === null &&
  row.brand === null &&
  row.availableQuantity === null
    ? {}
    : {
        metadata: {
          category: row.category,
          brand: row.brand,
          availableQuantity: row.availableQuantity,
        },
      }),
  id: row.id,
  sku: row.sku,
  name: row.name,
  sellingUom: row.sellingUom,
  minimumOrderQuantity: row.minimumOrderQuantity,
  price:
    row.priceAmount === null || row.priceCurrency === null
      ? null
      : { amount: row.priceAmount, currency: row.priceCurrency },
});
type RawOrder = Omit<OrderSummary, "createdAt"> & { createdAt: Date };
const orderSummary = (row: RawOrder): OrderSummary => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
});

export function createPostgresRepositories(
  pool: Pick<Pool, "query">,
  now: () => Date = () => new Date(),
): RepositoryPorts {
  const companyId = (scope: CompanyScope) =>
    checkedScope(scope).companyId.toLowerCase();
  const at = () => now().toISOString();
  const query = async <T extends QueryResultRow>(
    sql: string,
    values: unknown[],
  ): Promise<T[]> => {
    try {
      return (await pool.query<T>(sql, values)).rows;
    } catch {
      throw new PostgresStorageError();
    }
  };
  // One statement/snapshot also returns the total for an empty/beyond-end page.
  const list = async <T extends { id: string }>(
    sql: string,
    values: unknown[],
    page: PageRequest,
    sort: string,
  ): Promise<Page<T>> => {
    const request = checkedPage(page);
    const rows = await query<T & { __total: string }>(
      `WITH matching AS MATERIALIZED (${sql})
      SELECT n.total AS "__total", p.* FROM (SELECT count(*)::text AS total FROM matching) n
      LEFT JOIN LATERAL (SELECT * FROM matching ORDER BY ${sort}
        LIMIT $${values.length + 1} OFFSET $${values.length + 2}) p ON true`,
      [...values, request.limit, request.offset],
    );
    const total = Number(rows[0]?.__total);
    if (!Number.isSafeInteger(total) || total < 0)
      throw new PostgresStorageError();
    return {
      total,
      items: rows
        .filter((row) => row.id !== null)
        .map(({ __total: _total, ...item }) => item as unknown as T),
    };
  };
  return {
    companies: {
      async findById(scope) {
        return (
          (await query<CompanyProfile>(companySql, [companyId(scope)]))[0] ??
          null
        );
      },
    },
    users: {
      async findCustomerById(scope, id) {
        return (
          (
            await query<CustomerUserProfile>(userSql + " AND id=$2", [
              companyId(scope),
              id.toLowerCase(),
            ])
          )[0] ?? null
        );
      },
      async listCustomers(scope, page) {
        return list<CustomerUserProfile>(
          userSql,
          [companyId(scope)],
          page,
          "id ASC",
        );
      },
    },
    catalog: {
      async findEligibleById(scope, id) {
        const row = (
          await query<RawCatalog>(catalogSql + " AND p.id=$3", [
            companyId(scope),
            at(),
            id.toLowerCase(),
          ])
        )[0];
        return row ? catalogProduct(row) : null;
      },
      async listEligible(scope, page, filters) {
        const checked = checkedCatalogFilters(filters);
        const values: unknown[] = [companyId(scope), at()];
        let sql = catalogSql;
        const fold = (column: string) =>
          `translate(${column},'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz') COLLATE "C"`;
        for (const key of ["name", "sku", "category", "brand"] as const) {
          if (checked[key] === undefined) continue;
          values.push(checked[key]);
          const parameter = `$${values.length}::text COLLATE "C"`;
          sql += ["name", "sku"].includes(key)
            ? ` AND strpos(${fold("p." + key)},${parameter})>0`
            : ` AND ${fold("p." + key)}=${parameter}`;
        }
        if (checked.search !== undefined) {
          values.push(checked.search);
          sql += ` AND (strpos(${fold("p.name")},$${values.length}::text COLLATE "C")>0 OR strpos(${fold("p.sku")},$${values.length}::text COLLATE "C")>0)`;
        }
        if (checked.availability !== undefined)
          sql +=
            checked.availability === "unknown"
              ? " AND p.available_quantity IS NULL"
              : checked.availability === "available"
                ? " AND p.available_quantity>0"
                : " AND p.available_quantity=0";
        const result = await list<RawCatalog>(sql, values, page, "id ASC");
        return { total: result.total, items: result.items.map(catalogProduct) };
      },
    },
    orders: {
      async findHistory(scope, id) {
        const rows = await query<
          RawOrder & {
            source: string | null;
            confirmedByUserId: string | null;
            snapshot:
              import("../repositories/order-snapshots.js").OrderSnapshot | null;
          }
        >(
          orderSql.replace(
            " FROM orders",
            `, creation_origin->>'source' AS source, order_snapshot AS snapshot, ${confirmedOrderApproverSql} AS "confirmedByUserId" FROM orders`,
          ) + " AND id=$2 AND order_status <> 'DRAFT'",
          [companyId(scope), id.toLowerCase()],
        );
        const row = rows[0];
        return row
          ? {
              ...orderSummary(row),
              source: row.source,
              snapshot: row.snapshot,
              confirmedByUserId: row.confirmedByUserId,
            }
          : null;
      },
      async listHistory(scope, page, filters) {
        const values: unknown[] = [companyId(scope)];
        let sql = orderSql + " AND order_status <> 'DRAFT'";
        if (filters.search) {
          values.push(filters.search);
          sql +=
            ` AND strpos(translate(COALESCE(order_number,''),'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz') COLLATE "C", $` +
            values.length +
            '::text COLLATE "C")>0';
        }
        if (filters.from) {
          values.push(filters.from);
          sql +=
            " AND created_at >= $" +
            values.length +
            "::date::timestamp AT TIME ZONE 'UTC'";
        }
        if (filters.to) {
          values.push(filters.to);
          sql +=
            " AND created_at < ($" +
            values.length +
            "::date + 1)::timestamp AT TIME ZONE 'UTC'";
        }
        const request = checkedPage(page);
        const n = values.length;
        const rows = await query<
          RawOrder & { counts: Record<string, number>; total: string }
        >(
          `WITH scoped AS MATERIALIZED (${sql}),
        matching AS (SELECT * FROM scoped WHERE ($${n + 1}::text[] IS NULL OR status=ANY($${n + 1}::text[])))
        SELECT p.*, t.total, (SELECT jsonb_object_agg(status,num) FROM (SELECT status,count(*) num FROM scoped GROUP BY status) g) counts
        FROM (SELECT count(*)::text AS total FROM matching) t
        LEFT JOIN LATERAL(SELECT * FROM matching ORDER BY "createdAt" DESC,id LIMIT $${n + 2} OFFSET $${n + 3}) p ON true ORDER BY p."createdAt" DESC,p.id`,
          [
            ...values,
            filters.statuses ?? (filters.status ? [filters.status] : null),
            request.limit,
            request.offset,
          ],
        );
        const total = Number(rows[0]?.total);
        if (!Number.isSafeInteger(total) || total < 0)
          throw new PostgresStorageError();
        return {
          total,
          counts: rows[0]?.counts ?? {},
          items: rows.filter((r) => r.id !== null).map(orderSummary),
        };
      },
      async findById(scope, id) {
        const row = (
          await query<RawOrder>(orderSql + " AND id=$2", [
            companyId(scope),
            id.toLowerCase(),
          ])
        )[0];
        return row ? orderSummary(row) : null;
      },
      async list(scope, page, draftOwner) {
        const result = await list<RawOrder>(
          draftOwner
            ? orderSql + " AND order_status='DRAFT' AND created_by_user_id=$2"
            : orderSql,
          draftOwner ? [companyId(scope), draftOwner] : [companyId(scope)],
          page,
          '"createdAt" DESC, id ASC',
        );
        return { total: result.total, items: result.items.map(orderSummary) };
      },
    },
  };
}
