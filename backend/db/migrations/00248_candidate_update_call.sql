-- +goose Up
-- candidates (1.102.0): an update call with a candidate (their interest,
-- interviews and offers elsewhere, availability), a note of the update_call
-- kind like a contact's, with the sections a company sets in Settings ›
-- Dropdowns (candidate_update_call). Never salary: that stays on the
-- screening call, behind its own permission.
ALTER TABLE field_option DROP CONSTRAINT field_option_list_check;
ALTER TABLE field_option ADD CONSTRAINT field_option_list_check CHECK (list IN (
  'candidate_source', 'notice_period', 'industry', 'work_type', 'work_arrangement',
  'screening_call', 'reference_check', 'company_benefits', 'pre_offer_process', 'company_category',
  'contact_role', 'specialization', 'it_skill', 'certification', 'claim_receipt_type', 'claim_type',
  'contact_bd_call', 'contact_update_call', 'candidate_update_call'));

-- +goose Down
DELETE FROM field_option WHERE list = 'candidate_update_call';
DELETE FROM field_list_saved WHERE list = 'candidate_update_call';
ALTER TABLE field_option DROP CONSTRAINT field_option_list_check;
ALTER TABLE field_option ADD CONSTRAINT field_option_list_check CHECK (list IN (
  'candidate_source', 'notice_period', 'industry', 'work_type', 'work_arrangement',
  'screening_call', 'reference_check', 'company_benefits', 'pre_offer_process', 'company_category',
  'contact_role', 'specialization', 'it_skill', 'certification', 'claim_receipt_type', 'claim_type',
  'contact_bd_call', 'contact_update_call'));
