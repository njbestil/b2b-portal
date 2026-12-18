-- Existing rows have no known origin. Do not infer a channel from a role.
ALTER TABLE orders ADD COLUMN creation_origin jsonb
 CHECK (creation_origin IS NULL OR (
 jsonb_typeof(creation_origin)='object'
 AND creation_origin ?& ARRAY['actorId','actorRole','companyId','orderId','createdAt','version','source']
 AND creation_origin->>'companyId'=company_id::text
 AND creation_origin->>'orderId'=id::text
 AND creation_origin->>'actorId'=created_by_user_id::text
 AND creation_origin->>'source' IN ('PORTAL','PHONE','WHATSAPP','EMAIL','WALK_IN','PURCHASE_ORDER','INTERNAL','OTHER')
 ));
