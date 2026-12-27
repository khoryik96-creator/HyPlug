package companies

// Bola reads a client's terms of business (1.270.0), as it does their
// benefits: the signed terms dropped on the client's Documents or on Bola (or
// pasted) are read by the AI in the background, and the result waits for the
// recruiter who asked alone. Nothing is saved to the terms here: the
// recruiter reviews what was read in the Terms form and saves it there, as
// any edit. The text read is never kept (its file goes once read), logged or
// put in an audit entry; nor are the fees.

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// ReadTerms queues the AI's reading of a client's terms for the person asking
// (companies:read and assistant:use); the reading and its job are committed
// together.
func (s *Service) ReadTerms(ctx context.Context, p authz.Principal, companyID string, in ReadInput) (store.CompanyTermsReading, error) {
	var out store.CompanyTermsReading
	if !p.Can(api.PermissionAssistantUse) { // Bola's work, on Bola's AI allowance (the route needs companies:read)
		return out, apperr.New(api.ErrorCodeFORBIDDEN, "Reading a client's terms of business is Bola's work, and your role may not use Bola.")
	}
	source, ctype, name, data, err := whatToRead(in, readsTerms)
	if err != nil {
		return out, err
	}
	key := p.TenantID + "/trd_" + randomKey()
	if err := s.files.Put(key, data); err != nil {
		return out, err
	}
	var forgotten []string
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		names, err := q.CompanyNames(ctx, []string{companyID})
		if err != nil {
			return err
		}
		if len(names) == 0 {
			return apperr.NotFound("company")
		}
		access, err := s.readyToRead(ctx, tx, p.TenantID, readsTerms)
		if err != nil {
			return err
		}
		if forgotten, err = q.ForgetOldTermsReadings(ctx); err != nil {
			return err
		}
		var fileName *string
		if source == "file" {
			fileName = &name
		}
		out, err = q.InsertTermsReading(ctx, store.InsertTermsReadingParams{CompanyID: companyID, Source: source, FileName: fileName, StorageKey: &key})
		if err != nil {
			return err
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindCompanyReadTerms, api.CompanyReadTermsJob{
			ReadingId: out.ID, CompanyName: names[0].Name, DownloadUrl: s.files.SignedURL(key, readLinkTTL),
			ContentType: ctype, FileName: name, SizeBytes: int64(len(data)), Ai: access,
		}); err != nil {
			return err
		}
		// That Bola read a terms document, never what it says.
		changes := map[string]any{"readingId": out.ID, "source": source}
		if fileName != nil {
			changes["fileName"] = name
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "company.terms_read", EntityType: "company", EntityID: companyID, Changes: changes})
	})
	if err != nil {
		return out, errors.Join(err, s.files.Delete(key)) // rolled back: nothing refers to it
	}
	for _, k := range forgotten {
		if k != "" {
			_ = s.files.Delete(k) // a week-old reading's file, never read
		}
	}
	return out, nil
}

// TermsReading returns one of the person's own readings (another's is not found).
func (s *Service) TermsReading(ctx context.Context, p authz.Principal, companyID, id string) (store.CompanyTermsReading, error) {
	var out store.CompanyTermsReading
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = store.New(tx).GetTermsReading(ctx, store.GetTermsReadingParams{ID: id, CompanyID: companyID})
		if database.IsNoRows(err) {
			return apperr.NotFound("reading")
		}
		return err
	})
	return out, err
}

// termsRead handles company.terms_read: what the AI read, cleaned and kept
// for its asker (once: a delivery again changes nothing), the file read
// deleted, the tokens counted either way.
func (s *Service) termsRead(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.CompanyTermsReadJob
	if err := job.Decode(&r); err != nil {
		return err
	}
	params := store.SaveTermsReadingParams{
		ID: r.ReadingId, Status: "done",
		InputTokens: int32(min(max(r.InputTokens, 0), 1<<30)), OutputTokens: int32(min(max(r.OutputTokens, 0), 1<<30)), //nolint:gosec // capped
	}
	if v, err := r.Model.Get(); err == nil && v != "" {
		params.Model = clipPtr(v, 200)
	}
	if v, err := r.Error.Get(); r.Status == api.CompanyTermsReadJobStatusFailed || (err == nil && v != "") {
		if v == "" {
			v = "Bola could not read these terms."
		}
		params.Status, params.Error = "failed", clipPtr(v, 1000)
	} else {
		read, err := json.Marshal(CleanTermsRead(termsReadFromAPI(r)))
		if err != nil {
			return err
		}
		params.Result = read
	}
	row, err := store.New(tx).SaveTermsReading(ctx, params)
	if err != nil && !database.IsNoRows(err) {
		return err
	}
	var asker *string
	if err == nil {
		asker = &row.AskedBy
		s.forgetRead(ctx, row.ReadKey)
	}
	if s.ai == nil {
		return nil
	}
	return s.ai.RecordAI(ctx, tx, job.TenantID, readFeature, r.ReadingId, "", asker, int64(params.InputTokens), int64(params.OutputTokens))
}

// termsReadingDied ends a terms reading whose job was given up: failed, its
// file gone, and waiting no longer. No tokens are counted: none were reported.
func (s *Service) termsReadingDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var j struct {
		ReadingID string `json:"readingId"`
	}
	if err := job.Decode(&j); err != nil || j.ReadingID == "" {
		return nil //nolint:nilerr // an unreadable job names no reading
	}
	why := "Bola could not read these terms: the reading stopped before it finished. Try again."
	row, err := store.New(tx).SaveTermsReading(ctx, store.SaveTermsReadingParams{ID: j.ReadingID, Status: "failed", Error: &why})
	if database.IsNoRows(err) {
		return nil // read already, or gone with its company
	}
	if err != nil {
		return err
	}
	s.forgetRead(ctx, row.ReadKey)
	return nil
}

// forgetRead deletes the file a reading was made from.
func (s *Service) forgetRead(ctx context.Context, key string) {
	if key == "" {
		return
	}
	if err := s.files.Delete(key); err != nil {
		logx.From(ctx).Warn("could not remove a reading's file", "error", err)
	}
}

// termsReadFromAPI is the worker's reading as the domain has it.
func termsReadFromAPI(r api.CompanyTermsReadJob) TermsRead {
	out := TermsRead{SalaryCurrency: valueOf(r.SalaryCurrency), Notes: valueOf(r.Notes), CheckThese: r.CheckThese}
	if d := valueOf(r.SignedOn); d != nil {
		out.SignedOn = &d.Time
	}
	for _, t := range r.Tiers {
		out.Tiers = append(out.Tiers, TierFromAPI(t))
	}
	return out
}
