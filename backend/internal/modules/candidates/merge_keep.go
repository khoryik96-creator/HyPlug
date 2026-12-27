package candidates

// What a merge keeps so it can be undone for UndoMergeFor (1.192.0): the
// kept candidate's profile before and after (the empty fields it filled go
// back), the candidates module's own rows that moved, and what each other
// module moved, in its own words. Never a salary: a salary that moved is
// known by its version only, and stays in its own table.

import (
	"context"
	"encoding/json"
	"path"
	"reflect"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// mergeOwn is the candidates module's own rows a merge moved: screening
// calls by id, the work history and education taken whole (as they were, to
// tell later whether they changed), and the salary's version.
type mergeOwn struct {
	ScreeningCalls      []string        `json:"screeningCalls,omitempty"`
	Work                json.RawMessage `json:"work,omitempty"`
	Education           json.RawMessage `json:"education,omitempty"`
	CompensationVersion *int32          `json:"compensationVersion,omitempty"`
	// Who set the fields the merge filled, as it was on the candidate kept.
	Sources json.RawMessage `json:"sources,omitempty"`
}

// moverName names a module's part of a merge's record: its package
// ("documents"), which does not change from one version to the next.
func moverName(m RecordMover) string {
	t := reflect.TypeOf(m)
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	return path.Base(t.PkgPath())
}

// moveOthers runs every module's move, keeping what each undoable one moved.
func (s *Service) moveOthers(ctx context.Context, tx pgx.Tx, dupID, keepID string) (map[string]json.RawMessage, error) {
	moved := map[string]json.RawMessage{}
	for _, m := range s.movers {
		u, ok := m.(UndoableMover)
		if !ok {
			if err := m.MoveCandidate(ctx, tx, dupID, keepID); err != nil {
				return nil, err
			}
			continue
		}
		got, err := u.MoveCandidateKeeping(ctx, tx, dupID, keepID)
		if err != nil {
			return nil, err
		}
		if len(got) > 0 && string(got) != "null" {
			moved[moverName(m)] = got
		}
	}
	return moved, nil
}

// moveOwn moves the duplicate's screening calls, its salary when the kept
// candidate has none, and its work history and education when the kept
// candidate has none, saying what moved.
func moveOwn(ctx context.Context, q *store.Queries, dupID, keepID string) (mergeOwn, error) {
	var own mergeOwn
	if _, err := q.GetCompensation(ctx, keepID); database.IsNoRows(err) {
		c, err := q.GetCompensation(ctx, dupID)
		switch {
		case err == nil:
			v := c.Version
			own.CompensationVersion = &v
		case !database.IsNoRows(err):
			return own, err
		}
		if _, err := q.MoveCompensation(ctx, store.MoveCompensationParams{FromID: dupID, ToID: keepID}); err != nil {
			return own, err
		}
	} else if err != nil {
		return own, err
	}
	calls, err := q.MoveScreeningCallsNoted(ctx, store.MoveScreeningCallsNotedParams{FromID: dupID, ToID: keepID})
	if err != nil {
		return own, err
	}
	own.ScreeningCalls = calls
	// The duplicate's work history and education, if the kept candidate has none.
	if own.Work, err = wholeIfNone(ctx, q.WorkSnapshot, dupID, keepID); err != nil {
		return own, err
	}
	if err := q.MoveWorkIfNone(ctx, store.MoveWorkIfNoneParams{FromID: dupID, ToID: keepID}); err != nil {
		return own, err
	}
	if own.Education, err = wholeIfNone(ctx, q.EducationSnapshot, dupID, keepID); err != nil {
		return own, err
	}
	return own, q.MoveEducationIfNone(ctx, store.MoveEducationIfNoneParams{FromID: dupID, ToID: keepID})
}

// wholeIfNone is the duplicate's rows as they are when the kept candidate
// has none and they have some (they move), else nil (nothing moves).
func wholeIfNone(ctx context.Context, snapshot func(context.Context, string) ([]byte, error), dupID, keepID string) (json.RawMessage, error) {
	kept, err := snapshot(ctx, keepID)
	if err != nil || string(kept) != "[]" {
		return nil, err
	}
	theirs, err := snapshot(ctx, dupID)
	if err != nil || string(theirs) == "[]" {
		return nil, err
	}
	return theirs, nil
}

// keepMerge records the merge, to be undone until UndoMergeFor has passed,
// and returns its id.
func keepMerge(ctx context.Context, q *store.Queries, keepID, dupID string, before, after Profile, filled []string, own mergeOwn, moved map[string]json.RawMessage) (string, error) {
	if filled == nil {
		filled = []string{}
	}
	var enc [4][]byte
	for i, v := range []any{before, after, own, moved} {
		b, err := json.Marshal(v)
		if err != nil {
			return "", err
		}
		enc[i] = b
	}
	return q.InsertMerge(ctx, store.InsertMergeParams{
		KeptID: keepID, DuplicateID: dupID, KeptBefore: enc[0], KeptAfter: enc[1], Filled: filled,
		Own: enc[2], Moved: enc[3], UndoUntil: time.Now().Add(UndoMergeFor),
	})
}

// lockMerging holds candidates for a merge or an undo until the transaction
// ends, always in id order (two never wait on each other): a second merge of
// the same duplicate waits for the first, then finds them merged away.
func lockMerging(ctx context.Context, q *store.Queries, ids ...string) error {
	ids = slices.Compact(slices.Sorted(slices.Values(ids)))
	for _, id := range ids {
		if err := q.LockCandidateMerging(ctx, id); err != nil {
			return err
		}
	}
	return nil
}

// hide hides a merged duplicate as the Bin hides a record (seeing the Bin
// only while doing so: the row hidden must be seen to be written).
func hide(ctx context.Context, q *store.Queries, id string) error {
	if err := q.SetShowBinned(ctx, true); err != nil {
		return err
	}
	if _, err := q.BinCandidate(ctx, id); err != nil {
		return err
	}
	return q.SetShowBinned(ctx, false)
}

// MovedInto is what one module (its package: "jobadder") moved in each merge
// into a candidate that can still be undone, as its MoveCandidateKeeping said,
// in the caller's transaction.
func (m *Module) MovedInto(ctx context.Context, tx pgx.Tx, candidateID, module string) ([]json.RawMessage, error) {
	rows, err := store.New(tx).MovedIntoCandidate(ctx, store.MovedIntoCandidateParams{KeptID: candidateID, Module: module})
	out := make([]json.RawMessage, len(rows))
	for i, r := range rows {
		out[i] = r
	}
	return out, err
}
