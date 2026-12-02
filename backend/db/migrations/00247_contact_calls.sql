-- +goose Up
-- contacts (1.98.0): a business development call and an update call with a
-- client's contact, each a note of its own kind (counted as calls in the
-- activity report), with the questions a company sets in Settings ›
-- Dropdowns, as a reference check's are.
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_kind_check;
ALTER TABLE note ADD CONSTRAINT note_kind_check
  CHECK (kind IN ('general', 'screening', 'interview', 'call', 'reference', 'whatsapp', 'transcript', 'bd_call', 'update_call'));

ALTER TABLE field_option DROP CONSTRAINT field_option_list_check;
ALTER TABLE field_option ADD CONSTRAINT field_option_list_check CHECK (list IN (
  'candidate_source', 'notice_period', 'industry', 'work_type', 'work_arrangement',
  'screening_call', 'reference_check', 'company_benefits', 'pre_offer_process', 'company_category',
  'contact_role', 'specialization', 'it_skill', 'certification', 'claim_receipt_type', 'claim_type',
  'contact_bd_call', 'contact_update_call'));

-- The activity report counts these calls too: its index covers them.
CREATE INDEX note_calls_all_idx ON note (tenant_id, created_at)
  WHERE kind IN ('screening', 'reference', 'call', 'bd_call', 'update_call');
DROP INDEX IF EXISTS note_calls_idx;

-- +goose Down
CREATE INDEX note_calls_idx ON note (tenant_id, created_at) WHERE kind IN ('screening', 'reference', 'call');
DROP INDEX IF EXISTS note_calls_all_idx;
DELETE FROM field_option WHERE list IN ('contact_bd_call', 'contact_update_call');
DELETE FROM field_list_saved WHERE list IN ('contact_bd_call', 'contact_update_call');
ALTER TABLE field_option DROP CONSTRAINT field_option_list_check;
ALTER TABLE field_option ADD CONSTRAINT field_option_list_check CHECK (list IN (
  'candidate_source', 'notice_period', 'industry', 'work_type', 'work_arrangement',
  'screening_call', 'reference_check', 'company_benefits', 'pre_offer_process', 'company_category',
  'contact_role', 'specialization', 'it_skill', 'certification', 'claim_receipt_type', 'claim_type'));
-- The calls are kept, as calls.
UPDATE note SET kind = 'call' WHERE kind IN ('bd_call', 'update_call');
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_kind_check;
ALTER TABLE note ADD CONSTRAINT note_kind_check
  CHECK (kind IN ('general', 'screening', 'interview', 'call', 'reference', 'whatsapp', 'transcript'));
