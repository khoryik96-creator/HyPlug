package app

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// profileFromNewestCV: once a candidate's CV is read, and it is their newest,
// the profile is brought up to date from it (candidates.UpdateFromCV): a new
// CV says where they work now. Reading an older CV again changes nothing. One
// that came for someone merged into them (held) is not theirs to count while
// the merge can be undone: it changes nothing, nor does it keep another from
// being their newest. What became of it is kept with the reading, for when it
// may count after all (documents.ReadAgain, ReadMissed).
type profileFromNewestCV struct{ m *Modules }

func (a profileFromNewestCV) ReadDone(ctx context.Context, tx pgx.Tx, _, documentID string, profile *api.ParsedProfile) error {
	if profile == nil {
		return nil
	}
	candidateID, source, err := a.m.Documents.DocumentOwner(ctx, tx, documentID)
	if err != nil || source == "formatted" {
		return err
	}
	use, err := a.standing(ctx, tx, candidateID, documentID)
	if err != nil {
		return err
	}
	if use == documents.UseCounted {
		before, err := a.m.Documents.ReadingUse(ctx, tx, documentID)
		if err != nil {
			return err
		}
		cv := cvFromParsed(*profile)
		cv.FillOnly = before == documents.UseRefill
		if use, err = a.update(ctx, tx, candidateID, documentID, cv); err != nil {
			return err
		}
	}
	return a.m.Documents.SetReadingUse(ctx, tx, documentID, use)
}

// update brings the profile up to date, in a savepoint: the CV's details are
// kept even when it cannot be (a value the rules refuse, a save at the same
// time: "", or the candidate is in the Bin).
func (a profileFromNewestCV) update(ctx context.Context, tx pgx.Tx, candidateID, documentID string, cv candidates.FromCV) (use string, err error) {
	sp, err := tx.Begin(ctx)
	if err != nil {
		return "", err
	}
	failed := a.m.Candidates.UpdateFromCV(ctx, sp, candidateID, documentID, cv)
	if failed == nil {
		return documents.UseCounted, sp.Commit(ctx)
	}
	if err := sp.Rollback(ctx); err != nil {
		return "", err
	}
	seen, err := a.m.Candidates.Briefs(ctx, tx, []string{candidateID})
	if err != nil {
		return "", err
	}
	if _, there := seen[candidateID]; !there {
		return documents.UseHidden, nil
	}
	logx.From(ctx).WarnContext(ctx, "profile not updated from its newest CV", "candidate_id", candidateID, "document_id", documentID, "error", failed)
	return "", nil
}

// standing is how a CV stands among the candidate's: UseHeld, UseOlder, or
// their newest but for those held (UseCounted).
func (a profileFromNewestCV) standing(ctx context.Context, tx pgx.Tx, candidateID, documentID string) (string, error) {
	held := func(id string) (bool, error) { return a.m.Jobadder.GivenForDuplicate(ctx, tx, candidateID, id) }
	if is, err := held(documentID); err != nil || is {
		return documents.UseHeld, err
	}
	cvs, err := a.m.Documents.OwnCVs(ctx, tx, candidateID)
	if err != nil {
		return "", err
	}
	for _, id := range cvs {
		if id == documentID {
			return documents.UseCounted, nil
		}
		if is, err := held(id); err != nil || !is {
			return documents.UseOlder, err
		}
	}
	return documents.UseOlder, nil // in the Bin itself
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
