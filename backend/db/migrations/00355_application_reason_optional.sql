-- Rejected or withdrawn without a reason (the owner: "hard to input reason for
-- every candidate when they get rejected, so make it optional"): a reason and
-- its note stay only for a closed application, as before, but a closed one may
-- have none. (00353 and 00354 are taken by the recorded calls and the LinkedIn companion.)

-- +goose Up
ALTER TABLE application DROP CONSTRAINT application_reason_when_closed;
ALTER TABLE application ADD CONSTRAINT application_reason_when_closed CHECK (
  (reason IS NULL OR stage IN ('rejected', 'withdrawn')) AND (reason_note IS NULL OR stage IN ('rejected', 'withdrawn'))
);

-- +goose Down
UPDATE application SET reason = 'other' WHERE stage IN ('rejected', 'withdrawn') AND reason IS NULL;
ALTER TABLE application DROP CONSTRAINT application_reason_when_closed;
ALTER TABLE application ADD CONSTRAINT application_reason_when_closed CHECK (
  (stage IN ('rejected', 'withdrawn')) = (reason IS NOT NULL) AND (reason_note IS NULL OR reason IS NOT NULL)
);
