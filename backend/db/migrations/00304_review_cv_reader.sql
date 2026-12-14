-- +goose Up
-- The CV reader learns from corrections (1.194.0), reviewed: its server-wide
-- tables refuse text in a key as well as in a value. 00301's checks refuse a
-- string anywhere inside cv_reader_model.fields and cv_reader_batch.rows, but
-- a key is text too ({"phone": {"<a name>": 1}} passed). Now every key, at
-- every depth, must be one of the names the weights and numbers are kept
-- under: the fields the scorer learns and the numbers kept for each. These
-- tables hold no company data (no tenant_id, as exchange_rate).
-- Committed migrations are never edited (CI enforces this): add a new file.
ALTER TABLE cv_reader_model ADD CONSTRAINT cv_reader_model_fields_keys CHECK (NOT jsonb_path_exists(fields,
  'strict $.** ? (@.type() == "object").keyvalue() ? (!(@.key like_regex "^(fullName|email|phone|location|nationality|residenceCountry|workPass|weights|bias|sureFrom|examples|heldOut|learnedRight|fixedRight|use)$"))'));
ALTER TABLE cv_reader_batch ADD CONSTRAINT cv_reader_batch_rows_keys CHECK (NOT jsonb_path_exists(rows,
  'strict $.** ? (@.type() == "object").keyvalue() ? (!(@.key like_regex "^(fullName|email|phone|location|nationality|residenceCountry|workPass|group|label|fixed|features)$"))'));

-- +goose Down
ALTER TABLE cv_reader_batch DROP CONSTRAINT IF EXISTS cv_reader_batch_rows_keys;
ALTER TABLE cv_reader_model DROP CONSTRAINT IF EXISTS cv_reader_model_fields_keys;
