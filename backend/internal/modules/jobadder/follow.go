package jobadder

// An archive row brought into HyPlug follows its candidate. A merge moves
// it to the candidate kept (an undo moves exactly those back, with the notes
// and CVs that came from JobAdder for them since), so the
// archive page and the placements it was in open the live candidate. A
// candidate deleted for good takes the archive's record of them along
// (forget.go). A company or contact merged in HyPlug takes along the JobAdder
// records it was, and the waiting ones someone put on it (00348). All are the
// archive's own work, done as the system whoever started the merge or the
// deletion (row-level security shows archive rows only to roles that see
// every candidate).

import (
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// asSystem runs f as the system in the caller's transaction and company.
func asSystem(ctx context.Context, tx pgx.Tx, f func(q *store.Queries) error) error {
	q := store.New(tx)
	tenant, err := q.ArchiveTenant(ctx)
	if err != nil {
		return err
	}
	return database.AsSystem(ctx, tx, tenant, func() error { return f(q) })
}

// MoveCandidate moves the archive rows brought in as a merged duplicate to
// the candidate kept, in the merge's transaction (candidates.RecordMover).
func (m *Module) MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	_, err := m.MoveCandidateKeeping(ctx, tx, fromID, toID)
	return err
}

// mergeMoved is what a merge moved here: the archive rows, and when. What the
// import gave the candidate kept for them after that goes back with them.
type mergeMoved struct {
	People []string  `json:"people"`
	At     time.Time `json:"at"`
}

// readMoved reads it; before 1.276.0 it was the rows alone.
func readMoved(raw json.RawMessage) (m mergeMoved, err error) {
	if err := json.Unmarshal(raw, &m.People); err == nil {
		return m, nil
	}
	err = json.Unmarshal(raw, &m)
	return m, err
}

// MoveCandidateKeeping moves them as MoveCandidate does and says which
// (candidates.UndoableMover; nil when none).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	var moved mergeMoved
	err := asSystem(ctx, tx, func(q *store.Queries) (err error) {
		if moved.People, err = q.MoveJobadderPeopleToCandidate(ctx, store.MoveJobadderPeopleToCandidateParams{FromID: fromID, ToID: toID}); err != nil {
			return err
		}
		moved.At, err = q.JobadderClock(ctx)
		return err
	})
	if err != nil || len(moved.People) == 0 {
		return nil, err
	}
	return json.Marshal(moved)
}

// MoveCandidateBack moves exactly those back to the duplicate (an undone
// merge), with what the import gave the candidate kept for them since, or
// says what changed since.
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, raw json.RawMessage) (string, error) {
	moved, err := readMoved(raw)
	if err != nil || len(moved.People) == 0 {
		return "", err
	}
	changed := false
	err = asSystem(ctx, tx, func(q *store.Queries) error {
		back, err := q.MoveJobadderPeopleToCandidate(ctx, store.MoveJobadderPeopleToCandidateParams{FromID: toID, ToID: fromID, OnlyIds: moved.People})
		if changed = len(back) != len(moved.People); err != nil || changed {
			return err
		}
		return m.service.giveBack(ctx, tx, q, fromID, toID, moved)
	})
	if err != nil || !changed {
		return "", err
	}
	return "a JobAdder record they were brought in from changed", nil
}

// giveBack moves the notes and CVs that came from JobAdder for the duplicate
// since the merge (bring_later.go) from the candidate kept to them. One that
// is the kept one's too stays, and the next import gives the duplicate
// theirs, as it does a CV that found no room. A CV of either's that went to the
// Bin for one of the other's comes back where there is room now, and the kept
// one's own that came since are read again: beside the duplicate's, one may
// not have been their newest.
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
	made, err := q.JobadderCVsMadeSince(ctx, store.JobadderCVsMadeSinceParams{CandidateIds: []string{keptID, dupID}, Since: moved.At})
	if err != nil {
		return err
	}
	var replaced, kepts []string
	for _, cv := range made {
		if cv.Replaced != "" {
			replaced = append(replaced, cv.Replaced)
		}
		if cv.CandidateID == keptID {
			kepts = append(kepts, cv.ID)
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
	return q.ForgetJobadderResumesPlaced(ctx, again)
}

// GivenForDuplicate says whether one of a candidate's CVs came from JobAdder
// for someone merged into them since the merge, while it can still be undone:
// it does not change their profile by itself, as an undo could not take that
// back (it moves the CV, giveBack). A person can still use what it says.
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

// MoveCompany makes the JobAdder companies that were a merged duplicate the
// one kept, and puts there the waiting contacts and jobs someone put on the
// duplicate, in the merge's transaction (companies.RecordMover).
func (m *Module) MoveCompany(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	return m.service.moveClient(ctx, tx, "companies", fromID, toID, m.service.deps.Clients.CompaniesNamed)
}

// MoveContact does the same for a merged duplicate contact, and the waiting
// jobs someone gave them (contacts.RecordMover).
func (m *Module) MoveContact(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	return m.service.moveClient(ctx, tx, "contacts", fromID, toID, m.service.deps.Clients.ContactsNamed)
}

func (s *Service) moveClient(ctx context.Context, tx pgx.Tx, entity, fromID, toID string,
	named func(context.Context, pgx.Tx, []string) ([]Named, error),
) error {
	return asSystem(ctx, tx, func(q *store.Queries) error {
		if err := q.MoveJobadderTarget(ctx, store.MoveJobadderTargetParams{Entity: entity, FromID: fromID, ToID: toID}); err != nil {
			return err
		}
		rows, err := q.JobadderEditsNaming(ctx, fromID)
		if err != nil || len(rows) == 0 {
			return err
		}
		kept, err := named(ctx, tx, []string{toID})
		if err != nil {
			return err
		}
		for _, r := range rows {
			edits, err := ReadEdits(r.Edits)
			if err != nil {
				return err
			}
			for field, e := range edits {
				if !isRef(field) || e.ID != fromID {
					continue
				}
				if e.ID = toID; len(kept) > 0 {
					e.Value = &kept[0].Name
				}
				edits[field] = e
			}
			edited, err := ApplyEdits(r.Entity, []byte(r.Sent), edits)
			if err != nil {
				return err
			}
			if err := q.MoveJobadderEdit(ctx, store.MoveJobadderEditParams{ID: r.ID, Edits: ptr(edits.Kept()), EditedRecord: string(edited),
				ScoredAs: edits.ScoredAs(r.Entity, r.RecordSha256)}); err != nil {
				return err
			}
		}
		return nil
	})
}
