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
)

// giveBack moves the notes and CVs that came from JobAdder for the duplicate
// since the merge (bring_later.go) from the candidate kept to them. One that
// is the kept one's too stays, and the next import gives the duplicate
// theirs, as it does a CV that found no room. A CV of either's that went to the
// Bin for one of the other's comes back where there is room now, and all that
// came since are read again, each for whose it is now: beside the other's, one
// may not have been their newest. A note or CV of the duplicate's from before that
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
	if len(cvs) > 0 {
		if err := s.deps.Documents.MoveCVs(ctx, tx, keptID, dupID, cvs); err != nil {
			return err
		}
	}
	since, err := q.JobadderCVsGivenSince(ctx, store.JobadderCVsGivenSinceParams{CandidateIds: []string{keptID, dupID}, Since: moved.At})
	if err != nil {
		return err
	}
	var replaced, made []string
	for _, cv := range since {
		if cv.Replaced != "" {
			replaced = append(replaced, cv.Replaced)
		}
		if cv.Made && !slices.Contains(made, cv.DocumentID) {
			made = append(made, cv.DocumentID)
		}
		if cv.CandidateID != keptID {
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
	tenant, err := q.ArchiveTenant(ctx)
	if err != nil {
		return err
	}
	if err := s.deps.Documents.ReadAgain(ctx, tx, tenant, made); err != nil {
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
// (candidates.SettledMover): the CVs that came for the duplicate since are for
// good those of whoever has them now (the one kept, or who they were merged
// into since), and are read again to count for their profile, as they did not
// before (GivenForDuplicate).
func (m *Module) MergeSettled(ctx context.Context, tx pgx.Tx, raw json.RawMessage) error {
	moved, err := readMoved(raw)
	if err != nil || len(moved.People) == 0 {
		return err
	}
	return asSystem(ctx, tx, func(q *store.Queries) error {
		made, err := q.JobadderCVsMadeSince(ctx, store.JobadderCVsMadeSinceParams{People: moved.People, Since: moved.At})
		if err != nil || len(made) == 0 {
			return err
		}
		tenant, err := q.ArchiveTenant(ctx)
		if err != nil {
			return err
		}
		return m.service.deps.Documents.ReadAgain(ctx, tx, tenant, made)
	})
}

// GivenForDuplicate says whether one of a candidate's CVs came from JobAdder
// only for someone merged into them since the merge, while it can still be
// undone: it does not change their profile by itself until then, as an undo
// could not take that back (it moves the CV, giveBack). A person can still use
// what it says.
func (m *Module) GivenForDuplicate(ctx context.Context, tx pgx.Tx, candidateID, documentID string) (yes bool, err error) {
	err = asSystem(ctx, tx, func(q *store.Queries) error {
		files, err := q.JobadderFilesOfCV(ctx, documentID)
		if err != nil || !slices.ContainsFunc(files, func(f store.JobadderFilesOfCVRow) bool { return f.MadeDocument }) {
			return err // none: the team's own
		}
		raws, err := m.service.deps.Candidates.MergedIn(ctx, tx, candidateID)
		if err != nil {
			return err
		}
		merges := make([]mergeMoved, len(raws))
		for i, raw := range raws {
			if merges[i], err = readMoved(raw); err != nil {
				return err
			}
		}
		theirs := slices.ContainsFunc(files, func(f store.JobadderFilesOfCVRow) bool { // also of a record of the kept one's own
			return !f.Later || !slices.ContainsFunc(merges, func(m mergeMoved) bool { return slices.Contains(m.People, f.PersonID) && f.PlacedAt.After(m.At) })
		})
		yes = !theirs
		return nil
	})
	return yes, err
}
