package candidates

// Candidates › Possible duplicates (1.192.0, part 2): pairs of candidates
// that look like one person, with why, side by side; "Not the same person"
// is remembered so the pair never comes back; and the merges that can still
// be undone (the last 30 days).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// DuplicateSide is one candidate of a pair, as the list shows them.
type DuplicateSide struct {
	ID, FullName                                  string
	Version                                       int
	Email, AltEmail, Phone, AltPhone, LinkedinURL *string
	CurrentTitle, CurrentCompany, Location        *string
	CreatedAt                                     time.Time
}

// DuplicatePair is two candidates who may be one person: A was added first.
type DuplicatePair struct {
	A, B    DuplicateSide
	Reasons []string
	Via     string // how B came in, when the duplicate check put them on the list to review
}

// Duplicates returns the pairs of candidates the user may see who look like
// one person (CandidateDuplicatePairs), the surest first.
func (s *Service) Duplicates(ctx context.Context, p authz.Principal) ([]DuplicatePair, error) {
	out := []DuplicatePair{}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.SetSimilarNameThreshold(ctx); err != nil {
			return err
		}
		rows, err := q.CandidateDuplicatePairs(ctx)
		if err != nil || len(rows) == 0 {
			return err
		}
		ids := make([]string, 0, 2*len(rows))
		for _, r := range rows {
			ids = append(ids, r.AID, r.BID)
		}
		found, err := q.DuplicateSides(ctx, ids)
		if err != nil {
			return err
		}
		sides := make(map[string]DuplicateSide, len(found))
		for _, f := range found {
			sides[f.ID] = DuplicateSide{
				ID: f.ID, FullName: FullName(Profile{FirstName: f.FirstName, LastName: f.LastName}), Version: int(f.Version),
				Email: f.Email, AltEmail: f.AltEmail, Phone: f.Phone, AltPhone: f.AltPhone, LinkedinURL: f.LinkedinUrl,
				CurrentTitle: f.CurrentTitle, CurrentCompany: f.CurrentCompany, Location: f.Location, CreatedAt: f.CreatedAt,
			}
		}
		for _, r := range rows {
			a, okA := sides[r.AID]
			b, okB := sides[r.BID]
			if okA && okB {
				out = append(out, DuplicatePair{A: a, B: b, Reasons: r.Reasons, Via: r.Via})
			}
		}
		return nil
	})
	return out, err
}

// NotDuplicates remembers that two candidates are not the same person: the
// pair never comes back on the list (audited, ids only).
func (s *Service) NotDuplicates(ctx context.Context, p authz.Principal, id, otherID string) error {
	if id == otherID {
		var errs apperr.FieldErrors
		errs.Add("otherId", "is the same candidate")
		return errs.Err()
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		for _, c := range []string{id, otherID} {
			exists, err := q.CandidateExists(ctx, c)
			if err != nil {
				return err
			}
			if !exists {
				return apperr.NotFound("candidate")
			}
		}
		if err := q.MarkNotDuplicate(ctx, store.MarkNotDuplicateParams{A: id, B: otherID}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "candidate.not_duplicate", EntityType: "candidate", EntityID: id,
			Changes: map[string]any{"otherId": otherID}})
	})
}

// MergeRecord is a merge that can still be undone.
type MergeRecord struct {
	ID, KeptID, KeptName, DuplicateID, DuplicateName, MergedByName string
	MergedAt, UndoUntil                                            time.Time
}

// Merges returns the merges that can still be undone, newest first: into
// keptID only when it is not "".
func (s *Service) Merges(ctx context.Context, p authz.Principal, keptID string) ([]MergeRecord, error) {
	out := []MergeRecord{}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.SetShowBinned(ctx, true); err != nil { // the duplicates' names
			return err
		}
		var only *string
		if keptID != "" {
			only = &keptID
		}
		rows, err := q.ListMerges(ctx, only)
		if err != nil {
			return err
		}
		var who []string
		for _, r := range rows {
			who = append(who, r.MergedBy)
		}
		names := map[string]string{}
		if s.users != nil && len(who) > 0 {
			if names, err = s.users.UserNames(ctx, tx, who); err != nil {
				return err
			}
		}
		for _, r := range rows {
			by := names[r.MergedBy]
			if by == "" {
				by = "HyPlug" // a CV read into someone already here
			}
			out = append(out, MergeRecord{ID: r.ID, KeptID: r.KeptID, KeptName: r.KeptName, DuplicateID: r.DuplicateID, DuplicateName: r.DuplicateName,
				MergedByName: by, MergedAt: r.MergedAt, UndoUntil: r.UndoUntil})
		}
		return q.SetShowBinned(ctx, false)
	})
	return out, err
}

// ListCandidateDuplicates handles GET /v1/candidates/duplicates.
func (h *HTTP) ListCandidateDuplicates(ctx context.Context, _ api.ListCandidateDuplicatesRequestObject) (api.ListCandidateDuplicatesResponseObject, error) {
	pairs, err := h.svc.Duplicates(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.ListCandidateDuplicates200JSONResponse{Items: make([]api.CandidateDuplicatePair, len(pairs))}
	for i, p := range pairs {
		reasons := make([]api.CandidateDuplicateReason, len(p.Reasons))
		for j, r := range p.Reasons {
			reasons[j] = api.CandidateDuplicateReason(r)
		}
		via := orNull[string](nil)
		if p.Via != "" {
			via = orNull(&p.Via)
		}
		out.Items[i] = api.CandidateDuplicatePair{A: sideToAPI(p.A), B: sideToAPI(p.B), Reasons: reasons, Via: via}
	}
	return out, nil
}

func sideToAPI(s DuplicateSide) api.CandidateDuplicateSide {
	return api.CandidateDuplicateSide{
		Id: s.ID, FullName: s.FullName, Version: s.Version, Email: orNull(s.Email), AltEmail: orNull(s.AltEmail),
		Phone: orNull(s.Phone), AltPhone: orNull(s.AltPhone), LinkedinUrl: orNull(s.LinkedinURL),
		CurrentTitle: orNull(s.CurrentTitle), CurrentCompany: orNull(s.CurrentCompany), Location: orNull(s.Location), CreatedAt: s.CreatedAt,
	}
}

// MarkCandidatesNotDuplicates handles POST /v1/candidates/duplicates/not-same.
func (h *HTTP) MarkCandidatesNotDuplicates(ctx context.Context, req api.MarkCandidatesNotDuplicatesRequestObject) (api.MarkCandidatesNotDuplicatesResponseObject, error) {
	if err := h.svc.NotDuplicates(ctx, authz.MustFromContext(ctx), req.Body.CandidateId, req.Body.OtherId); err != nil {
		return nil, err
	}
	return api.MarkCandidatesNotDuplicates204Response{}, nil
}

// ListCandidateMerges handles GET /v1/candidate-merges.
func (h *HTTP) ListCandidateMerges(ctx context.Context, req api.ListCandidateMergesRequestObject) (api.ListCandidateMergesResponseObject, error) {
	kept := ""
	if req.Params.CandidateId != nil {
		kept = *req.Params.CandidateId
	}
	merges, err := h.svc.Merges(ctx, authz.MustFromContext(ctx), kept)
	if err != nil {
		return nil, err
	}
	out := api.ListCandidateMerges200JSONResponse{Items: make([]api.CandidateMergeRecord, len(merges))}
	for i, m := range merges {
		out.Items[i] = api.CandidateMergeRecord{Id: m.ID, KeptId: m.KeptID, KeptName: m.KeptName, DuplicateId: m.DuplicateID, DuplicateName: m.DuplicateName,
			MergedByName: m.MergedByName, MergedAt: m.MergedAt, UndoUntil: m.UndoUntil}
	}
	return out, nil
}

// UndoCandidateMerge handles POST /v1/candidate-merges/{mergeId}/undo.
func (h *HTTP) UndoCandidateMerge(ctx context.Context, req api.UndoCandidateMergeRequestObject) (api.UndoCandidateMergeResponseObject, error) {
	kept, dup, err := h.svc.UndoMerge(ctx, authz.MustFromContext(ctx), req.MergeId)
	if err != nil {
		return nil, err
	}
	return api.UndoCandidateMerge200JSONResponse{KeptId: kept, DuplicateId: dup}, nil
}
