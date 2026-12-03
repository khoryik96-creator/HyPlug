-- +goose Up
-- field_rule (1.109.0): a company's mandatory fields on the contact and
-- company forms too, beside the candidate and job forms. Committed migrations
-- are never edited (CI enforces this): add a new file.
ALTER TABLE field_rule DROP CONSTRAINT field_rule_form_check;
ALTER TABLE field_rule ADD CONSTRAINT field_rule_form_check CHECK (form IN ('candidate', 'job', 'contact', 'company'));

-- +goose Down
DELETE FROM field_rule WHERE form IN ('contact', 'company');
ALTER TABLE field_rule DROP CONSTRAINT field_rule_form_check;
ALTER TABLE field_rule ADD CONSTRAINT field_rule_form_check CHECK (form IN ('candidate', 'job'));
