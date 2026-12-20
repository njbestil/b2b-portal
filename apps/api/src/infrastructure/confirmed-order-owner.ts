/** Private read evidence for a Sales-created order's retained customer approval.
 * Use only in a company-scoped query on the orders table. Never expose as HTTP data. */
export const confirmedOrderApproverSql = `COALESCE((SELECT c.decided_by_user_id FROM order_confirmations c JOIN users maker ON maker.id=coalesce(orders.draft_owner_id,orders.created_by_user_id) WHERE c.order_id=orders.id AND c.company_id=orders.company_id AND c.status='CONFIRMED' AND maker.role IN ('SALES_STAFF','INTERNAL_ADMIN') AND maker.company_id IS NULL), orders.draft_owner_id)`;
