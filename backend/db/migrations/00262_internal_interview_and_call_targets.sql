-- +goose Up
-- candidates, contacts and reports (1.145.0): an internal interview with a
-- candidate and a meeting with a client's contact, each a note of its own
-- kind with the sections a company sets in Settings › Dropdowns
-- (candidate_internal_interview, contact_client_meeting), as an update
-- call's are. The activity report counts them, and counts calls with
-- candidates apart from calls with clients' contacts: each has its own
-- target.
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_kind_check;
ALTER TABLE note ADD CONSTRAINT note_kind_check
  CHECK (kind IN ('general', 'screening', 'interview', 'call', 'reference', 'whatsapp', 'transcript',
                  'bd_call', 'update_call', 'internal_interview', 'client_meeting'));

ALTER TABLE field_option DROP CONSTRAINT field_option_list_check;
ALTER TABLE field_option ADD CONSTRAINT field_option_list_check CHECK (list IN (
  'candidate_source', 'notice_period', 'industry', 'work_type', 'work_arrangement',
  'screening_call', 'reference_check', 'company_benefits', 'pre_offer_process', 'company_category',
  'contact_role', 'specialization', 'it_skill', 'certification', 'claim_receipt_type', 'claim_type',
  'contact_bd_call', 'contact_update_call', 'candidate_update_call', 'candidate_internal_interview',
  'contact_client_meeting'));

-- The activity report reads internal interviews and client meetings with the calls.
CREATE INDEX note_activity_idx ON note (tenant_id, created_at)
  WHERE kind IN ('screening', 'reference', 'call', 'bd_call', 'update_call', 'internal_interview', 'client_meeting');
DROP INDEX IF EXISTS note_calls_all_idx;

-- Null: no target for that activity. "calls" stays the calls with
-- candidates.
ALTER TABLE activity_target
  ADD COLUMN client_calls integer CHECK (client_calls BETWEEN 0 AND 100000),
  ADD COLUMN internal_interviews integer CHECK (internal_interviews BETWEEN 0 AND 100000),
  ADD COLUMN client_meetings integer CHECK (client_meetings BETWEEN 0 AND 100000);

-- +goose Down
ALTER TABLE activity_target DROP COLUMN client_meetings, DROP COLUMN internal_interviews, DROP COLUMN client_calls;
CREATE INDEX note_calls_all_idx ON note (tenant_id, created_at)
  WHERE kind IN ('screening', 'reference', 'call', 'bd_call', 'update_call');
DROP INDEX IF EXISTS note_activity_idx;
DELETE FROM field_option WHERE list IN ('candidate_internal_interview', 'contact_client_meeting');
DELETE FROM field_list_saved WHERE list IN ('candidate_internal_interview', 'contact_client_meeting');
ALTER TABLE field_option DROP CONSTRAINT field_option_list_check;
ALTER TABLE field_option ADD CONSTRAINT field_option_list_check CHECK (list IN (
  'candidate_source', 'notice_period', 'industry', 'work_type', 'work_arrangement',
  'screening_call', 'reference_check', 'company_benefits', 'pre_offer_process', 'company_category',
  'contact_role', 'specialization', 'it_skill', 'certification', 'claim_receipt_type', 'claim_type',
  'contact_bd_call', 'contact_update_call', 'candidate_update_call'));
-- The interviews and meetings are kept, as general notes.
UPDATE note SET kind = 'general' WHERE kind IN ('internal_interview', 'client_meeting');
ALTER TABLE note DROP CONSTRAINT IF EXISTS note_kind_check;
ALTER TABLE note ADD CONSTRAINT note_kind_check
  CHECK (kind IN ('general', 'screening', 'interview', 'call', 'reference', 'whatsapp', 'transcript',
                  'bd_call', 'update_call'));
