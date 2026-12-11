-- leads module (1.169.0): the company's LinkedIn page as the ad named it
-- (the companion reads it with each LinkedIn job), kept on the lead, so Find
-- HR can read the company's page and fill in a new company from it before
-- the lead is linked to one. Committed migrations are never edited: add a new file.

-- +goose Up
ALTER TABLE job_lead ADD COLUMN company_page text CHECK (company_page ~ '^https://www\.linkedin\.com/company/[A-Za-z0-9%_.-]{1,200}/$');

-- +goose Down
ALTER TABLE job_lead DROP COLUMN company_page;
