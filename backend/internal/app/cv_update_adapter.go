package app

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// profileFromNewestCV: once a candidate's CV is read, and it is their newest,
// the profile is brought up to date from it (candidates.UpdateFromCV): a new
// CV says where they work now. Reading an older CV again changes nothing. A
// newer one that came for someone merged into them (held) is not theirs to
// count: it changes nothing itself.
type profileFromNewestCV struct{ m *Modules }

func (a profileFromNewestCV) ReadDone(ctx context.Context, tx pgx.Tx, _, documentID string, profile *api.ParsedProfile) error {
	if profile == nil {
		return nil
	}
	candidateID, source, err := a.m.Documents.DocumentOwner(ctx, tx, documentID)
	if err != nil || source == "formatted" {
		return err
	}
	if newest, err := a.newest(ctx, tx, candidateID, documentID); err != nil {
		return err
	} else if !newest {
		return a.m.Documents.SetMissed(ctx, tx, documentID, false)
	}
	cv := cvFromParsed(*profile)
	if cv.ReadAt, err = a.m.Documents.ReadAt(ctx, tx, documentID); err != nil {
		return err
	}
	for try := 1; ; try++ {
		failed, err := a.update(ctx, tx, candidateID, documentID, cv)
		if err != nil {
			return err
		}
		if failed == nil {
			return a.m.Documents.SetMissed(ctx, tx, documentID, false)
		}
		seen, err := a.m.Candidates.Briefs(ctx, tx, []string{candidateID})
		if err != nil {
			return err
		}
		if _, there := seen[candidateID]; !there { // in the Bin: used once they are back
			return a.m.Documents.SetMissed(ctx, tx, documentID, true)
		}
		if database.IsNoRows(failed) && try < 3 {
			continue // someone saved the profile meanwhile: from what it is now
		}
		logx.From(ctx).WarnContext(ctx, "profile not updated from its newest CV", "candidate_id", candidateID, "document_id", documentID, "error", failed)
		return nil
	}
}

// update is UpdateFromCV in a savepoint: the CV's details are kept even when
// the profile cannot be updated from them (failed: a value the rules refuse, a
// save at the same time).
func (a profileFromNewestCV) update(ctx context.Context, tx pgx.Tx, candidateID, documentID string, cv candidates.FromCV) (failed, err error) {
	sp, err := tx.Begin(ctx)
	if err != nil {
		return nil, err
	}
	if failed = a.m.Candidates.UpdateFromCV(ctx, sp, candidateID, documentID, cv); failed != nil {
		return failed, sp.Rollback(ctx)
	}
	return nil, sp.Commit(ctx)
}

// newest says whether a CV is the candidate's newest, but for those held.
func (a profileFromNewestCV) newest(ctx context.Context, tx pgx.Tx, candidateID, documentID string) (bool, error) {
	cvs, err := a.m.Documents.OwnCVs(ctx, tx, candidateID)
	if err != nil {
		return false, err
	}
	for _, id := range cvs {
		if id == documentID {
			return true, nil
		}
		if held, err := a.m.Jobadder.GivenForDuplicate(ctx, tx, candidateID, id); err != nil || !held {
			return false, err
		}
	}
	return false, nil
}

// notForDuplicate is next, but for a CV that came from JobAdder for someone
// merged into the candidate while the merge can still be undone: it is with
// their CVs, and changes or suggests nothing by itself.
func notForDuplicate(m *Modules, next documents.ReadDoneHook) documents.ReadDoneHook {
	return func(ctx context.Context, tx pgx.Tx, tenantID, documentID string, profile *api.ParsedProfile) error {
		candidateID, _, err := m.Documents.DocumentOwner(ctx, tx, documentID)
		if err != nil {
			return err
		}
		if held, err := m.Jobadder.GivenForDuplicate(ctx, tx, candidateID, documentID); err != nil || held {
			return err
		}
		return next(ctx, tx, tenantID, documentID, profile)
	}
}
