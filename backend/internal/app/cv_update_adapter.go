package app

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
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
	if newest, err := a.newest(ctx, tx, candidateID, documentID); err != nil || !newest {
		return err
	}
	// In a savepoint: the CV's details are kept even when the profile cannot
	// be updated from them (a value the rules refuse, a save at the same time).
	sp, err := tx.Begin(ctx)
	if err != nil {
		return err
	}
	if err := a.m.Candidates.UpdateFromCV(ctx, sp, candidateID, documentID, cvFromParsed(*profile)); err != nil {
		logx.From(ctx).WarnContext(ctx, "profile not updated from its newest CV", "candidate_id", candidateID, "document_id", documentID, "error", err)
		return sp.Rollback(ctx)
	}
	return sp.Commit(ctx)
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
