-- shortlists (1.253.16): any CV of a candidate may go on a client link, their
-- own uploads too, which are replaced and deleted more often than one HyPlug
-- made. A CV deleted for good no longer takes the candidate off the client's
-- link, with the client's answer: their place stays, without a CV
-- (document_id NULL), and the client's page says that it is no longer
-- available. A candidate, application or job deleted for good still takes
-- the place with it (00171).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE client_shortlist_candidate
  ALTER COLUMN document_id DROP NOT NULL,
  DROP CONSTRAINT client_shortlist_candidate_document_fk,
  ADD CONSTRAINT client_shortlist_candidate_document_fk FOREIGN KEY (document_id) REFERENCES document (id) ON DELETE SET NULL;

-- +goose Down
DELETE FROM client_shortlist_candidate WHERE document_id IS NULL;
ALTER TABLE client_shortlist_candidate
  ALTER COLUMN document_id SET NOT NULL,
  DROP CONSTRAINT client_shortlist_candidate_document_fk,
  ADD CONSTRAINT client_shortlist_candidate_document_fk FOREIGN KEY (document_id) REFERENCES document (id) ON DELETE CASCADE;
