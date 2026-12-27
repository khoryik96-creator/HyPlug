package candidates

// Undoing a merge (1.192.0): within UndoMergeFor the duplicate comes back
// with what was theirs, as long as nothing has changed it since; then the
// upkeep deletes them for good (PurgeExpiredMerges).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// mergeChanged refuses an undo, saying what changed since the merge.
func mergeChanged(what string) error {
	return apperr.New(api.ErrorCodeCANDIDATEMERGECHANGED, "This merge cannot be undone: since the merge, "+what+". Nothing was changed.")
}

// UndoMerge puts the duplicate of merge mergeID back as they were: their row
// shown again, the fields the merge filled on the candidate kept emptied
// again, and what moved (theirs: notes, CVs and files, applications, emails,
// links and the rest, salary, screening calls, work history) moved back. It
// is refused (CANDIDATE_MERGE_CHANGED) when anything of that changed since,
// and is not found once UndoMergeFor has passed. It returns both ids.
func (s *Service) UndoMerge(ctx context.Context, p authz.Principal, mergeID string) (keptID, dupID string, err error) {
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if s.industries != nil {
			if err := s.industries.LockIn(ctx, tx); err != nil {
				return err
			}
		}
		q := store.New(tx)
		// The duplicate is hidden as the Bin hides a record; so is what of theirs is in the Bin.
		if err := q.SetShowBinned(ctx, true); err != nil {
			return err
		}
		m, err := q.LockMerge(ctx, mergeID)
		if database.IsNoRows(err) || (err == nil && !m.UndoUntil.After(time.Now())) {
			return apperr.NotFound("merge")
		}
		if err != nil {
			return err
		}
		keptID, dupID = m.KeptID, m.DuplicateID
		if err := lockMerging(ctx, q, keptID, dupID); err != nil {
			return err
		}
		// A duplicate the user may not see is not theirs to bring back (their
		// list of merges leaves it out): restoring would leave them hidden for
		// good, with what was theirs moved back to them.
		if dup, err := q.GetCandidate(ctx, dupID); database.IsNoRows(err) || (err == nil && dup.BinnedAt == nil) {
			return apperr.NotFound("merge")
		} else if err != nil {
			return err
		}
		keep, err := q.GetCandidate(ctx, m.KeptID)
		if database.IsNoRows(err) || (err == nil && keep.BinnedAt != nil) {
			return mergeChanged("the candidate kept was put in the Bin or merged into another")
		}
		if err != nil {
			return err
		}
		if err := s.unfill(ctx, q, keep, m); err != nil {
			return err
		}
		if err := showAgain(ctx, tx, dupID); errors.Is(err, ErrEmailTaken) || database.IsUniqueViolation(err, emailUniqueIndex) {
			return mergeChanged("another candidate was given their email")
		} else if err != nil {
			return err
		}
		if err := s.moveOthersBack(ctx, tx, dupID, keptID, m.Moved); err != nil {
			return err
		}
		if err := moveOwnBack(ctx, q, dupID, keptID, FullName(fromRow(keep).Profile), m.Own); err != nil {
			return err
		}
		for _, e := range []audit.Entry{
			{Action: "candidate.merge_undone", EntityType: "candidate", EntityID: keptID,
				Changes: map[string]any{"duplicateId": dupID, "mergeId": m.ID, "emptied": m.Filled}},
			{Action: "candidate.unmerged", EntityType: "candidate", EntityID: dupID, Changes: map[string]any{"keptId": keptID, "mergeId": m.ID}},
		} {
			if err := audit.Record(ctx, tx, e); err != nil {
				return err
			}
		}
		if err := q.DeleteMerge(ctx, m.ID); err != nil {
			return err
		}
		return q.SetShowBinned(ctx, false)
	})
	return keptID, dupID, err
}

// unfill empties again the fields the merge filled on the candidate kept,
// unless one was changed since (refused): who set them is as it was before
// the merge (a field a person emptied stays theirs, so a CV does not fill it).
func (s *Service) unfill(ctx context.Context, q *store.Queries, keep store.Candidate, m store.CandidateMerge) error {
	if len(m.Filled) == 0 {
		return nil
	}
	var before, after Profile
	if err := json.Unmarshal(m.KeptBefore, &before); err != nil {
		return err
	}
	if err := json.Unmarshal(m.KeptAfter, &after); err != nil {
		return err
	}
	current := fromRow(keep).Profile
	restored, changed := UnfillFrom(current, before, after, m.Filled)
	if changed != "" {
		return mergeChanged(FieldChanged(FullName(current), changed))
	}
	if _, err := q.UpdateCandidate(ctx, updateParams(keep.ID, int(keep.Version), restored)); err != nil {
		return err
	}
	if err := q.ForgetFieldSources(ctx, store.ForgetFieldSourcesParams{CandidateID: keep.ID, Fields: m.Filled}); err != nil {
		return err
	}
	var own mergeOwn
	if err := json.Unmarshal(m.Own, &own); err != nil || len(own.Sources) == 0 {
		return err
	}
	return q.RestoreFieldSources(ctx, own.Sources)
}

// moveOthersBack has every module that kept what it moved put it back, the
// last to move first; the first to say something changed refuses the undo.
func (s *Service) moveOthersBack(ctx context.Context, tx pgx.Tx, dupID, keptID string, raw []byte) error {
	moved := map[string]json.RawMessage{}
	if err := json.Unmarshal(raw, &moved); err != nil {
		return err
	}
	for i := len(s.movers) - 1; i >= 0; i-- {
		u, ok := s.movers[i].(UndoableMover)
		if !ok {
			continue
		}
		got, ok := moved[moverName(u)]
		if !ok {
			continue
		}
		what, err := u.MoveCandidateBack(ctx, tx, dupID, keptID, got)
		if err != nil {
			return err
		}
		if what != "" {
			return mergeChanged(what)
		}
	}
	return nil
}

// moveOwnBack moves the candidates module's own rows back to the duplicate:
// screening calls, work history, education and salary, each only as it came.
func moveOwnBack(ctx context.Context, q *store.Queries, dupID, keptID, keptName string, raw []byte) error {
	var own mergeOwn
	if err := json.Unmarshal(raw, &own); err != nil {
		return err
	}
	if len(own.ScreeningCalls) > 0 {
		back, err := q.MoveScreeningCallsBack(ctx, store.MoveScreeningCallsBackParams{FromID: keptID, ToID: dupID, Ids: own.ScreeningCalls})
		if err != nil {
			return err
		}
		if len(back) != len(own.ScreeningCalls) {
			return mergeChanged("a screening or update call that moved was deleted")
		}
	}
	if own.Work != nil {
		same, err := q.SameWork(ctx, store.SameWorkParams{CandidateID: keptID, Want: own.Work})
		if err != nil {
			return err
		}
		if !same {
			return mergeChanged(keptName + "'s work history was changed")
		}
		if err := q.MoveWork(ctx, store.MoveWorkParams{FromID: keptID, ToID: dupID}); err != nil {
			return err
		}
	}
	if own.Education != nil {
		same, err := q.SameEducation(ctx, store.SameEducationParams{CandidateID: keptID, Want: own.Education})
		if err != nil {
			return err
		}
		if !same {
			return mergeChanged(keptName + "'s education was changed")
		}
		if err := q.MoveEducation(ctx, store.MoveEducationParams{FromID: keptID, ToID: dupID}); err != nil {
			return err
		}
	}
	if own.CompensationVersion != nil {
		n, err := q.MoveCompensationBack(ctx, store.MoveCompensationBackParams{FromID: keptID, ToID: dupID, Version: *own.CompensationVersion})
		if err != nil {
			return err
		}
		if n == 0 {
			return mergeChanged(keptName + "'s salary was changed")
		}
	}
	return nil
}

// PurgeExpiredMerges deletes for good, in every company, the duplicates
// whose merge can no longer be undone (UndoMergeFor has passed), at most
// limit of them, each in its own transaction (the upkeep). One that fails
// is reported and the rest still go: the oldest first, a failing one would
// otherwise hold back every other company's for good. It returns how many
// went.
func (m *Module) PurgeExpiredMerges(ctx context.Context, limit int) (int, error) {
	due, err := store.New(m.service.pool).MergesExpired(ctx, int32(min(limit, 10000))) //nolint:gosec // capped
	if err != nil {
		return 0, fmt.Errorf("finding merges to purge: %w", err)
	}
	purged := 0
	var failed []error
	for _, d := range due {
		if ctx.Err() != nil {
			return purged, errors.Join(append(failed, ctx.Err())...)
		}
		gone := false
		err := database.InTx(ctx, m.service.pool, authz.System(d.TenantID), func(tx pgx.Tx) error {
			q := store.New(tx)
			if err := q.SetShowBinned(ctx, true); err != nil {
				return err
			}
			mg, err := q.LockMerge(ctx, d.ID)
			if database.IsNoRows(err) || (err == nil && mg.UndoUntil.After(time.Now())) {
				return nil // undone meanwhile
			}
			if err != nil {
				return err
			}
			// The duplicate's own rows go with it (and the merge with them).
			if _, err := q.PurgeCandidate(ctx, mg.DuplicateID); err != nil {
				return err
			}
			if err := m.service.settled(ctx, tx, mg); err != nil {
				return err
			}
			gone = true
			return audit.Record(ctx, tx, audit.Entry{Action: "candidate.merge_purged", EntityType: "candidate", EntityID: mg.DuplicateID,
				Changes: map[string]any{"keptId": mg.KeptID, "mergeId": mg.ID}})
		})
		if err != nil {
			failed = append(failed, fmt.Errorf("purging merge %s: %w", d.ID, err))
			continue
		}
		if gone {
			purged++
		}
	}
	return purged, errors.Join(failed...)
}

// settled tells the modules that want to know (SettledMover) that a merge can
// no longer be undone.
func (s *Service) settled(ctx context.Context, tx pgx.Tx, m store.CandidateMerge) error {
	moved := map[string]json.RawMessage{}
	if err := json.Unmarshal(m.Moved, &moved); err != nil {
		return err
	}
	for _, mover := range s.movers {
		u, ok := mover.(SettledMover)
		if !ok {
			continue
		}
		if got, ok := moved[moverName(u)]; ok {
			if err := u.MergeSettled(ctx, tx, m.KeptID, got); err != nil {
				return err
			}
		}
	}
	return nil
}
