package candidates

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// RecordMover moves another module's records about a candidate (CVs, jobs,
// notes) when two duplicates are merged, inside the merge's transaction.
type RecordMover interface {
	MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error
}

// UndoableMover is a RecordMover whose move a merge can put back for
// UndoMergeFor (1.192.0). MoveCandidateKeeping moves as MoveCandidate does
// and returns what it moved, as the module itself reads it back (kept with
// the merge; nil when nothing moved). MoveCandidateBack moves exactly that
// back from toID to fromID, or says in a few words what changed since ("a
// note was deleted"): the undo is then refused, and nothing is changed.
type UndoableMover interface {
	RecordMover
	MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error)
	MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error)
}

// SettledMover is an UndoableMover told when a merge can no longer be undone:
// what it moved (moved) is the candidate kept's (keptID) for good.
type SettledMover interface {
	UndoableMover
	MergeSettled(ctx context.Context, tx pgx.Tx, keptID string, moved json.RawMessage) error
}

// MoveRecordsWith sets the modules whose records follow a merge. Called by
// internal/app once every module exists (they depend on this one).
func (m *Module) MoveRecordsWith(movers ...RecordMover) { m.service.movers = movers }

// FillFrom returns keep with every empty field taken from dup, and the names
// of the fields filled.
func FillFrom(keep, dup Profile) (Profile, []string) {
	var filled []string
	fill := func(name string, k **string, d *string) {
		if *k == nil && d != nil {
			*k = d
			filled = append(filled, name)
		}
	}
	// The duplicate's email and phone and their alternates: one the kept
	// candidate lacks fills their first, then their alternate, so the
	// duplicate's other one is not lost; one they already have, as either,
	// is not taken again (never the same number as both).
	has := func(k *string, v string) bool { return k != nil && *k == v }
	both := func(first, alt string, k1, k2 **string, theirs ...*string) {
		for _, v := range theirs {
			switch {
			case v == nil || has(*k1, *v) || has(*k2, *v):
			case *k1 == nil:
				fill(first, k1, v)
			default:
				fill(alt, k2, v)
			}
		}
	}
	both("email", "altEmail", &keep.Email, &keep.AltEmail, dup.Email, dup.AltEmail)
	both("phone", "altPhone", &keep.Phone, &keep.AltPhone, dup.Phone, dup.AltPhone)
	fill("nationality", &keep.Nationality, dup.Nationality)
	fill("residenceCountry", &keep.ResidenceCountry, dup.ResidenceCountry)
	fill("linkedinUrl", &keep.LinkedinURL, dup.LinkedinURL)
	fill("availability", &keep.Availability, dup.Availability)
	fill("industry", &keep.Industry, dup.Industry)
	fill("specialization", &keep.Specialization, dup.Specialization)
	fill("currentTitle", &keep.CurrentTitle, dup.CurrentTitle)
	fill("currentCompany", &keep.CurrentCompany, dup.CurrentCompany)
	fill("location", &keep.Location, dup.Location)
	fill("source", &keep.Source, dup.Source)
	if keep.WorkAuthorization == nil && dup.WorkAuthorization != nil {
		keep.WorkAuthorization, filled = dup.WorkAuthorization, append(filled, "workAuthorization")
	}
	if keep.NoticePeriod == nil && dup.NoticePeriod != nil {
		keep.NoticePeriod, filled = dup.NoticePeriod, append(filled, "noticePeriod")
	}
	// Tags, skills and certifications are joined, the kept candidate's first (up to what a
	// profile may hold): the duplicate's are not lost.
	if joined := joinLabels(keep.Tags, dup.Tags, maxTags); len(joined) > len(CleanLabels(keep.Tags)) {
		keep.Tags, filled = joined, append(filled, "tags")
	}
	if joined := joinLabels(keep.Skills, dup.Skills, maxSkills); len(joined) > len(CleanLabels(keep.Skills)) {
		keep.Skills, filled = joined, append(filled, "skills")
	}
	if joined := joinLabels(keep.Certifications, dup.Certifications, maxCertifications); len(joined) > len(CleanLabels(keep.Certifications)) {
		keep.Certifications, filled = joined, append(filled, "certifications")
	}
	return keep, filled
}

func joinLabels(keep, dup []string, limit int) []string {
	out := CleanLabels(append(append([]string{}, keep...), dup...))
	if len(out) > limit {
		out = out[:limit]
	}
	return out
}

// Merge moves duplicate dupID into keepID (its CVs, jobs, notes, salary if
// keepID has none, and its values for keepID's empty fields) and hides it
// for UndoMergeFor (then it is deleted for good), all in one transaction.
// version is keepID's version as loaded.
func (s *Service) Merge(ctx context.Context, p authz.Principal, keepID, dupID string, version int) (View, error) {
	if keepID == dupID {
		var errs apperr.FieldErrors
		errs.Add("duplicateId", "is the same candidate")
		return View{}, errs.Err()
	}
	var out View
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if s.industries != nil {
			if err := s.industries.LockIn(ctx, tx); err != nil {
				return err
			}
		}
		q := store.New(tx)
		// Another merge or undo of either goes first: then the duplicate
		// merged away meanwhile is not found, and nothing moves twice.
		if err := lockMerging(ctx, q, keepID, dupID); err != nil {
			return err
		}
		keepRow, err := q.GetCandidate(ctx, keepID)
		if database.IsNoRows(err) {
			return apperr.NotFound("candidate")
		}
		if err != nil {
			return err
		}
		if int(keepRow.Version) != version {
			return apperr.StaleVersion("candidate").WithDetail("currentVersion", keepRow.Version)
		}
		dupRow, err := q.GetCandidate(ctx, dupID)
		if database.IsNoRows(err) {
			var errs apperr.FieldErrors
			errs.Add("duplicateId", "no such candidate")
			return errs.Err()
		}
		if err != nil {
			return err
		}
		row, err := s.mergeRows(ctx, tx, keepRow, dupRow, version)
		if err != nil {
			return err
		}
		if out, err = s.loadView(ctx, tx, s.users, p, fromRow(row)); err != nil {
			return err
		}
		return s.pageShown(ctx, tx, out)
	})
	return out, err
}

// MergeCandidate handles POST /v1/candidates/{candidateId}/merge.
func (h *HTTP) MergeCandidate(ctx context.Context, req api.MergeCandidateRequestObject) (api.MergeCandidateResponseObject, error) {
	view, err := h.svc.Merge(ctx, authz.MustFromContext(ctx), req.CandidateId, req.Body.DuplicateId, req.Body.Version)
	if err != nil {
		return nil, err
	}
	return api.MergeCandidate200JSONResponse(candidateToAPI(view)), nil
}

// mergeRows moves dupRow's records and empty-field values into keepRow and
// hides dupRow, in the caller's transaction (see Merge). What puts the
// duplicate back is kept for UndoMergeFor (keepMerge); then the upkeep
// deletes it for good.
func (s *Service) mergeRows(ctx context.Context, tx pgx.Tx, keepRow, dupRow store.Candidate, version int) (store.Candidate, error) {
	if s.industries != nil {
		if err := s.industries.LockIn(ctx, tx); err != nil {
			return keepRow, err
		}
	}
	q := store.New(tx)
	keepID, dupID := keepRow.ID, dupRow.ID
	moved, err := s.moveOthers(ctx, tx, dupID, keepID)
	if err != nil {
		return keepRow, err
	}
	own, err := moveOwn(ctx, q, dupID, keepID)
	if err != nil {
		return keepRow, err
	}
	before, dup := fromRow(keepRow).Profile, fromRow(dupRow).Profile
	after, filled := FillFrom(before, dup)
	// Who set the duplicate's values, read before it goes; and who set the
	// kept candidate's fields that fill, for an undo to put back.
	dupSources, err := loadSources(ctx, q, dupID)
	if err != nil {
		return keepRow, err
	}
	if len(filled) > 0 {
		if own.Sources, err = q.FieldSourcesSnapshot(ctx, store.FieldSourcesSnapshotParams{CandidateID: keepID, Fields: filled}); err != nil {
			return keepRow, err
		}
	}
	// The duplicate is hidden first: its email may be moving to the kept
	// candidate (one hidden as the Bin hides holds none).
	if err := hide(ctx, q, dupID); err != nil {
		return keepRow, err
	}
	var row store.Candidate
	if len(filled) > 0 {
		if row, err = q.UpdateCandidate(ctx, updateParams(keepID, version, after)); err != nil {
			return keepRow, err
		}
		s.used.learnAny(after) // the duplicate's tags and skills are suggested at once
		// A value a person set on the duplicate is theirs on the kept candidate too.
		if err := keepMergedPersons(ctx, q, keepID, dupSources, dup, before, after); err != nil {
			return keepRow, err
		}
	} else {
		row, err = q.TouchCandidate(ctx, store.TouchCandidateParams{ID: keepID, ExpectedVersion: int32(version)}) //nolint:gosec // checked record version
		if err != nil {
			return keepRow, err
		}
	}
	mergeID, err := keepMerge(ctx, q, keepID, dupID, before, after, filled, own, moved)
	if err != nil {
		return keepRow, err
	}
	for _, e := range []audit.Entry{
		{Action: "candidate.merged", EntityType: "candidate", EntityID: keepID,
			Changes: map[string]any{"duplicateId": dupID, "duplicateName": FullName(fromRow(dupRow).Profile), "filled": filled, "mergeId": mergeID}},
		{Action: "candidate.merged_into", EntityType: "candidate", EntityID: dupID, Changes: map[string]any{"keptId": keepID, "mergeId": mergeID}},
	} {
		if err := audit.Record(ctx, tx, e); err != nil {
			return keepRow, err
		}
	}
	return row, nil
}

// MergeInto merges candidate dupID into keepID (as Merge, without a person's
// version check), in the caller's transaction: an imported CV whose email
// belongs to keepID joins them.
func (m *Module) MergeInto(ctx context.Context, tx pgx.Tx, keepID, dupID string) error {
	q := store.New(tx)
	if err := lockMerging(ctx, q, keepID, dupID); err != nil {
		return err
	}
	keepRow, err := q.GetCandidate(ctx, keepID)
	if err != nil {
		return err
	}
	dupRow, err := q.GetCandidate(ctx, dupID)
	if err != nil {
		return err
	}
	// A CV says nothing about work status: the one an import started with
	// is the company's default, not news about the candidate kept.
	dupRow.Availability, dupRow.AvailabilitySince = nil, nil
	_, err = m.service.mergeRows(ctx, tx, keepRow, dupRow, int(keepRow.Version))
	return err
}
