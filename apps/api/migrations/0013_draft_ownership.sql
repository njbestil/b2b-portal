-- Creator and creation_origin remain immutable. The last event names the editor.
ALTER TABLE orders ADD COLUMN draft_ownership jsonb NOT NULL DEFAULT '[]'::jsonb
 CHECK (jsonb_typeof(draft_ownership)='array');
ALTER TABLE orders ADD COLUMN draft_owner_id uuid REFERENCES users(id);
ALTER TABLE orders ADD CONSTRAINT draft_owner_matches_history CHECK (
 (draft_owner_id IS NULL AND draft_ownership='[]'::jsonb)
 OR (draft_owner_id IS NOT NULL AND (draft_ownership->-1->>'owner')::uuid IS NOT DISTINCT FROM draft_owner_id)
);
