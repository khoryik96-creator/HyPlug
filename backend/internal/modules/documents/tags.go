package documents

// Tagging a candidate's CVs (1.228.0): a recruiter marks one as the main CV
// (shown first and opened by default), and moves a CV between the
// candidate's own and formatted when it was uploaded as the other (a
// formatted CV uploaded as their own, say). A CV the candidate sent stays
// theirs to keep: tagged formatted, it still cannot be deleted
// (first_source keeps what it was).

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// cvSources are what a CV can be tagged as.
var cvSources = map[string]bool{"original": true, "jobstreet": true, "linkedin": true, "formatted": true, "other": true}

// Tag changes what a CV is tagged as (source) and whether it is the
// candidate's main CV; nil leaves either as it is.
func (s *Service) Tag(ctx context.Context, p authz.Principal, id string, source *string, main *bool) (Document, error) {
	var errs apperr.FieldErrors
	switch {
	case source == nil && main == nil:
		errs.Add("source", "say what it is, or whether it is the main CV")
	case source != nil && !cvSources[*source]:
		errs.Add("source", "one of original, jobstreet, linkedin, formatted or other")
	}
	if err := errs.Err(); err != nil {
		return Document{}, err
	}
	var out Document
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.GetDocument(ctx, id) // row-level security: only documents the user may see
		if database.IsNoRows(err) || (err == nil && row.BinnedAt != nil) {
			return apperr.NotFound("document")
		}
		if err != nil {
			return err
		}
		if !IsCV(row.Source) {
			return notACV()
		}
		// One change to a candidate's CVs at a time: two made main at once is not a server error.
		if err := q.LockCandidateCVs(ctx, row.CandidateID); err != nil {
			return err
		}
		// A formatted CV made with the salary: only for those who may see salaries, and it stays
		// formatted (as the candidate's own it would be opened by all and read by search and matching).
		salary, err := s.salaryCV(ctx, tx, row)
		if err != nil {
			return err
		}
		if salary && source != nil && *source != "formatted" {
			var errs apperr.FieldErrors
			errs.Add("source", "a formatted CV made with the salary stays a formatted CV")
			return errs.Err()
		}
		changes := map[string]any{"candidateId": row.CandidateID, "fileName": row.FileName}
		if source != nil && *source != row.Source {
			from := row.Source
			if row, err = s.retag(ctx, tx, p.TenantID, row, *source); err != nil {
				return err
			}
			changes["source"] = map[string]any{"from": from, "to": *source}
		}
		if main != nil && (*main != row.IsMain || (*main && row.MainAuto)) { // chosen now, where it was by itself
			if err := q.ClearMainDocument(ctx, row.CandidateID); err != nil {
				return err
			}
			if *main {
				if row, err = q.SetMainDocument(ctx, store.SetMainDocumentParams{ID: id, Auto: false}); database.IsNoRows(err) {
					return apperr.NotFound("document") // moved to the Bin meanwhile
				} else if err != nil {
					return err
				}
			} else if row, err = q.GetDocument(ctx, id); err != nil {
				return err
			}
			changes["main"] = *main
		}
		out = fromRow(row)
		if len(changes) == 2 { // nothing changed
			return nil
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "document.tagged", EntityType: "document", EntityID: id, Changes: changes})
	})
	return out, err
}

// retag moves a CV to another source. Between the candidate's own and
// formatted it takes a slot in the other category (none free: DOCUMENT_LIMIT),
// and search by meaning and job matching are told, as when a CV goes to the
// Bin or comes back: a formatted CV is not read as the candidate's.
func (s *Service) retag(ctx context.Context, tx pgx.Tx, tenantID string, row store.Document, source string) (store.Document, error) {
	q := store.New(tx)
	wasFormatted, toFormatted := row.Source == "formatted", source == "formatted"
	if wasFormatted != toFormatted {
		if err := q.LockCandidateCVs(ctx, row.CandidateID); err != nil {
			return row, err
		}
		ids, err := q.CVsInCategory(ctx, store.CVsInCategoryParams{CandidateID: row.CandidateID, Formatted: toFormatted})
		if err != nil {
			return row, err
		}
		if len(ids) >= cvLimit(toFormatted) {
			kind := "of their own"
			if toFormatted {
				kind = "formatted"
			}
			return row, apperr.New(api.ErrorCodeDOCUMENTLIMIT, fmt.Sprintf(
				"This candidate has %d CVs %s already, the most they keep: move one to the Bin first.", cvLimit(toFormatted), kind)).
				WithDetail("limit", cvLimit(toFormatted))
		}
	}
	tagged, err := q.TagDocumentSource(ctx, store.TagDocumentSourceParams{ID: row.ID, Source: source})
	if database.IsNoRows(err) {
		return tagged, apperr.NotFound("document") // moved to the Bin meanwhile
	}
	if err != nil || wasFormatted == toFormatted {
		return tagged, err
	}
	if err := settleMain(ctx, tx, row.CandidateID); err != nil {
		return tagged, err
	}
	if tagged, err = q.GetDocument(ctx, row.ID); err != nil { // the main CV now, or no more
		return tagged, err
	}
	// "original" stands for any CV of their own: the hooks run for it.
	if err := s.cvBinned(ctx, tx, tenantID, row.CandidateID, row.ID, "original", toFormatted); err != nil {
		return tagged, err
	}
	return tagged, s.cvChanged(ctx, tx, tenantID, tagged) // what they sent changed: their jobs' scores are worked out again
}

// TagDocument handles PATCH /v1/documents/{documentId}.
func (h *HTTP) TagDocument(ctx context.Context, req api.TagDocumentRequestObject) (api.TagDocumentResponseObject, error) {
	var source *string
	if req.Body.Source != nil {
		v := string(*req.Body.Source)
		source = &v
	}
	doc, err := h.svc.Tag(ctx, authz.MustFromContext(ctx), req.DocumentId, source, req.Body.Main)
	if err != nil {
		return nil, err
	}
	return api.TagDocument200JSONResponse(documentToAPI(doc, false)), nil
}
