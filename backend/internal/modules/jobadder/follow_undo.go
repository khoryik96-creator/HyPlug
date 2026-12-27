package jobadder

// A merge of two candidates and what JobAdder sent of the duplicate since
// (follow.go): an undone merge gives it back to them, and until the merge can
// no longer be undone their CVs change nothing on the kept one's profile.

import (
	"context"
	"encoding/json"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// giveBack moves the notes and CVs that came from JobAdder for the duplicate
// since the merge (bring_later.go) from the candidate kept to them. One that
// is the kept one's too stays, and the next import gives the duplicate
// theirs, as it does a CV that found no room. A CV of either's that went to the
// Bin for one of the other's comes back where there is room now, and the kept
// one's own that came since are read again: beside the duplicate's, one may
// not have been their newest. A note or CV of the duplicate's from before that
// counted as the kept one's too, meanwhile, went back with them: the next
// import gives the kept one theirs.
func (s *Service) giveBack(ctx context.Context, tx pgx.Tx, q *store.Queries, dupID, keptID string, moved mergeMoved) error {
	notes, err := q.JobadderNotesGivenSince(ctx, store.JobadderNotesGivenSinceParams{KeptID: keptID, People: moved.People, Since: moved.At})
	if err != nil {
		return err
	}
	var theirs []string
	for _, n := range notes {
		if !n.Stays {
			theirs = append(theirs, n.LiveNotes...)
		} else if err := q.ForgetJobadderNoteLive(ctx, store.ForgetJobadderNoteLiveParams{PersonID: n.PersonID, NoteID: n.NoteID}); err != nil {
			return err
		}
	}
	if len(theirs) > 0 {
		if err := s.deps.Notes.MoveNotes(ctx, tx, keptID, dupID, theirs); err != nil {
			return err
		}
	}
	if err := q.ForgetJobadderNotesGoneBack(ctx, store.ForgetJobadderNotesGoneBackParams{KeptID: keptID, People: moved.People, Since: moved.At}); err != nil {
		return err
	}
	files, err := q.JobadderResumesGivenSince(ctx, store.JobadderResumesGivenSinceParams{KeptID: keptID, People: moved.People, Since: moved.At})
	if err != nil {
		return err
	}
	var cvs, again []string
	for _, f := range files {
		if f.Moves {
			cvs = append(cvs, f.DocumentID)
		} else {
			again = append(again, f.ID)
		}
	}
	tenant, err := q.ArchiveTenant(ctx)
	if err != nil {
		return err
	}
	if len(cvs) > 0 {
		if err := s.deps.Documents.MoveCVs(ctx, tx, tenant, keptID, dupID, cvs); err != nil {
			return err
		}
	}
	since, err := q.JobadderCVsGivenSince(ctx, store.JobadderCVsGivenSinceParams{CandidateIds: []string{keptID, dupID}, Since: moved.At})
	if err != nil {
		return err
	}
	var replaced, kepts []string
	for _, cv := range since {
		if cv.Replaced != "" {
			replaced = append(replaced, cv.Replaced)
		}
		if cv.CandidateID != keptID {
			continue
		}
		if cv.MadeDocument {
			kepts = append(kepts, cv.DocumentID)
			continue
		}
		owner, err := s.deps.Documents.OwnerOf(ctx, tx, cv.DocumentID)
		if err != nil {
			return err
		}
		if owner != "" && owner != keptID { // the duplicate had that very file
			again = append(again, cv.FileID)
		}
	}
	if err := s.deps.Documents.RestoreReplaced(ctx, tx, replaced); err != nil {
		return err
	}
	if err := s.deps.Documents.ReadAgain(ctx, tx, tenant, kepts); err != nil {
		return err
	}
	if len(again) == 0 {
		return nil
	}
	if err := q.KeepJobadderResumesMade(ctx, store.KeepJobadderResumesMadeParams{Ids: again, KeptID: keptID}); err != nil {
		return err
	}
	return q.ForgetJobadderResumesPlaced(ctx, again)
}

// MergeSettled is told that a merge can no longer be undone
// (candidates.SettledMover): the CVs that came for the duplicate since are the
// kept one's for good, and are read again to count for their profile, as they
// did not before (GivenForDuplicate).
func (m *Module) MergeSettled(ctx context.Context, tx pgx.Tx, keptID string, raw json.RawMessage) error {
	moved, err := readMoved(raw)
	if err != nil || len(moved.People) == 0 {
		return err
	}
	return asSystem(ctx, tx, func(q *store.Queries) error {
		made, err := q.JobadderCVsMadeSince(ctx, store.JobadderCVsMadeSinceParams{People: moved.People, Since: moved.At})
		if err != nil || len(made) == 0 {
			return err
		}
		var theirs []string
		for _, id := range made {
			owner, err := m.service.deps.Documents.OwnerOf(ctx, tx, id)
			if err != nil {
				return err
			}
			if owner == keptID {
				theirs = append(theirs, id)
			}
		}
		tenant, err := q.ArchiveTenant(ctx)
		if err != nil {
			return err
		}
		return m.service.deps.Documents.ReadAgain(ctx, tx, tenant, theirs)
	})
}

// GivenForDuplicate says whether one of a candidate's CVs came from JobAdder
// for someone merged into them since the merge, while it can still be undone:
// it does not change their profile by itself until then, as an undo could not
// take that back (it moves the CV, giveBack). A person can still use what it
// says.
func (m *Module) GivenForDuplicate(ctx context.Context, tx pgx.Tx, candidateID, documentID string) (yes bool, err error) {
	err = asSystem(ctx, tx, func(q *store.Queries) error {
		given, err := q.JobadderResumeGivenLater(ctx, documentID)
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		merges, err := m.service.deps.Candidates.MergedIn(ctx, tx, candidateID)
		if err != nil {
			return err
		}
		for _, raw := range merges {
			moved, err := readMoved(raw)
			if err != nil {
				return err
			}
			yes = yes || (slices.Contains(moved.People, given.PersonID) && given.PlacedAt.After(moved.At))
		}
		return nil
	})
	return yes, err
}
