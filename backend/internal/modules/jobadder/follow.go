package jobadder

// An archive row brought into HyPlug follows its candidate. A merge moves
// it to the candidate kept (an undo moves exactly those back), so the
// archive page and the placements it was in open the live candidate. A
// candidate deleted for good (the Bin) takes the archive's record of them
// along: their fields, pay, files and the notes about no one else go, and
// the row stays emptied, keyed by their JobAdder id, so that running the
// import again leaves them out instead of bringing them back. Both are the
// archive's own work, done as the system whoever started the merge or the
// deletion (row-level security shows archive rows only to roles that see
// every candidate).

import (
	"context"
	"encoding/json"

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

// MoveCandidateKeeping moves them as MoveCandidate does and says which
// (candidates.UndoableMover; nil when none).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	var moved []string
	err := asSystem(ctx, tx, func(q *store.Queries) error {
		var err error
		moved, err = q.MoveJobadderPeopleToCandidate(ctx, store.MoveJobadderPeopleToCandidateParams{FromID: fromID, ToID: toID})
		return err
	})
	if err != nil || len(moved) == 0 {
		return nil, err
	}
	return json.Marshal(moved)
}

// MoveCandidateBack moves exactly those back to the duplicate (an undone
// merge), or says what changed since.
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var ids []string
	if err := json.Unmarshal(moved, &ids); err != nil {
		return "", err
	}
	if len(ids) == 0 {
		return "", nil
	}
	var back []string
	err := asSystem(ctx, tx, func(q *store.Queries) error {
		var err error
		back, err = q.MoveJobadderPeopleToCandidate(ctx, store.MoveJobadderPeopleToCandidateParams{FromID: toID, ToID: fromID, OnlyIds: ids})
		return err
	})
	if err != nil || len(back) == len(ids) {
		return "", err
	}
	return "a JobAdder record they were brought in from changed", nil
}

// ForgetCandidate empties the archive's record of the people brought in as
// a candidate deleted for good, in the Bin's transaction, and returns the
// stored files to remove once it commits.
func (m *Module) ForgetCandidate(ctx context.Context, tx pgx.Tx, candidateID string) ([]string, error) {
	var keys []string
	err := asSystem(ctx, tx, func(q *store.Queries) error {
		ids, err := q.JobadderPeopleOfCandidate(ctx, candidateID)
		if err != nil || len(ids) == 0 {
			return err
		}
		if keys, err = q.JobadderFilesToErase(ctx, ids); err != nil {
			return err
		}
		for _, step := range []func(context.Context, []string) error{
			q.DeleteJobadderNotesOnlyAbout, q.UnlinkJobadderNotePeople, q.DeleteJobadderFilesOfPeople,
			q.DeleteJobadderCompensations, q.DeleteJobadderCvFixesOfPeople, q.EraseJobadderPeople,
		} {
			if err := step(ctx, ids); err != nil {
				return err
			}
		}
		return nil
	})
	return keys, err
}
