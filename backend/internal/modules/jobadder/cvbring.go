package jobadder

// Bring into HyPlug and the CV check (1.206.0): what the person's résumé
// fixed, as accepted, is used in place of JobAdder's values (bring.go);
// JobAdder's own stay on the archive row as written, and search finds the
// person by either name. A name the CV reader read that an owner or admin
// skipped (it read the name wrong) is kept as a correction of that reading
// once the résumé is one of the candidate's CVs: the CV reader learns from
// it (1.194.0).

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Fields are the fields fixed from the CV (names only, sorted: for the audit).
func (a Accepted) Fields() []string {
	out := make([]string, 0, len(a))
	for f := range a {
		out = append(out, f)
	}
	slices.Sort(out)
	return out
}

// nameCorrected keeps a skipped name of the résumé read as a correction of
// its reading, when that résumé became one of the candidate's CVs (kept, by
// archive file). The reading is the archive's (as the system: the bringer
// may not read CVs' readings).
func (s *Service) nameCorrected(ctx context.Context, tx pgx.Tx, p authz.Principal, personID, candidateID string, kept map[string]CVKept) error {
	if s.deps.Reader == nil || len(kept) == 0 {
		return nil
	}
	var skipped store.SkippedJobadderCvNameRow
	found := false
	if err := database.AsSystem(ctx, tx, p.TenantID, func() error {
		var err error
		skipped, err = store.New(tx).SkippedJobadderCvName(ctx, personID)
		if database.IsNoRows(err) {
			return nil
		}
		found = err == nil
		return err
	}); err != nil || !found {
		return err
	}
	cv, ok := kept[skipped.FileID]
	if !ok || skipped.DecidedBy == nil || skipped.Reader == nil {
		return nil
	}
	return s.deps.Reader.NameCorrected(ctx, tx, cv.ID, candidateID, *skipped.Reader, *skipped.DecidedBy)
}
