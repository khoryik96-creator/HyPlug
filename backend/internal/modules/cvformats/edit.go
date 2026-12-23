package cvformats

// Editing a CV Studio formatted CV on the page (1.76.0): what it says is kept
// in CV Studio's structure; an edit is laid out again by CV Studio's renderer
// on the AI worker (cv.render_studio, no AI asked) and saved in place of the
// formatted CV it was made from, which goes to the Bin. A blind one is checked
// again for the candidate's identity first.

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// savingFor is how long an edit is taken to be being laid out: one not back by
// then is taken as lost (the worker down), so it never blocks editing for good.
const savingFor = 15 * time.Minute

const (
	notEditable = "This formatted CV cannot be edited on the page (made before HyPlug kept what it says, or deleted): format it again to edit it."
	lostEdit    = "It was not laid out in time (is the AI worker running?): save again."
)

// keptContent is what a finished CV Studio run says, to keep (nil when the
// worker sent none: an older worker).
func keptContent(r api.CvStudioFormattedJob) (content, levels []byte, err error) {
	cv, err := r.Cv.Get()
	if err != nil || cv == nil {
		return nil, nil, nil //nolint:nilerr // none sent
	}
	if content, err = json.Marshal(cv); err != nil {
		return nil, nil, err
	}
	var lv []api.StudioCvBulletLevel
	if r.BulletLevels != nil {
		lv = *r.BulletLevels
	}
	levels, err = json.Marshal(cleanLevels(lv))
	return content, levels, err
}

// saving tells whether an edit is being laid out now.
func saving(run StudioCV, now time.Time) bool {
	return run.DraftSince != nil && now.Sub(*run.DraftSince) < savingFor
}

// editable checks that a run's formatted CV can be edited, and is still there
// (its file is not read: the page asks this every moment while it saves).
func (s *Service) editable(ctx context.Context, tx pgx.Tx, run StudioCV) error {
	if run.Status != "done" || run.Content == nil || run.DocumentID == nil {
		return apperr.New(api.ErrorCodeSTUDIOCVNOTEDITABLE, notEditable)
	}
	candidateID, source, err := s.deps.Files.FormattedOwner(ctx, tx, *run.DocumentID)
	if e, ok := apperr.As(err); database.IsNoRows(err) || (ok && e.Code == api.ErrorCodeNOTFOUND) {
		return apperr.New(api.ErrorCodeSTUDIOCVNOTEDITABLE, notEditable)
	}
	if err != nil {
		return err
	}
	if source != "formatted" || candidateID != run.CandidateID {
		return apperr.New(api.ErrorCodeSTUDIOCVNOTEDITABLE, notEditable)
	}
	return nil
}

// contentOf is what the page shows: the edit being laid out, or the last one
// not saved (with why), else what the CV says.
func contentOf(run StudioCV, now time.Time) (api.StudioCvContent, error) {
	out := api.StudioCvContent{
		StudioCvId: run.ID, CandidateId: run.CandidateID, Version: int(run.ContentVersion), Blind: run.Blind,
		Alignment: api.StudioCvAlignment(run.Alignment), DocumentId: *run.DocumentID, FileName: val(run.FileName),
		BulletLevels: []api.StudioCvBulletLevel{},
	}
	out.Error.SetNull()
	content, levels := run.Content, run.BulletLevels
	if run.Draft != nil {
		content, levels = run.Draft, run.DraftLevels
		out.Saving = saving(run, now)
		switch {
		case run.DraftError != nil:
			out.Error.Set(*run.DraftError)
		case !out.Saving:
			out.Error.Set(lostEdit)
		}
	}
	if err := json.Unmarshal(content, &out.Cv); err != nil {
		return out, err
	}
	if len(levels) > 0 {
		if err := json.Unmarshal(levels, &out.BulletLevels); err != nil {
			return out, err
		}
	}
	return out, nil
}

// StudioContent returns what a CV Studio formatted CV says, to edit it.
func (s *Service) StudioContent(ctx context.Context, p authz.Principal, id string) (api.StudioCvContent, error) {
	var out api.StudioCvContent
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		run, err := store.New(tx).GetStudioCv(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("studio CV")
		}
		if err != nil {
			return err
		}
		if _, err := s.deps.Candidates.ForCV(ctx, tx, p, run.CandidateID); err != nil {
			return err
		}
		if err := s.editable(ctx, tx, run); err != nil {
			return err
		}
		out, err = contentOf(run, time.Now())
		return err
	})
	return out, err
}

// SaveStudioContent queues an edited CV Studio CV to be laid out again and
// saved in place of the formatted CV it was made from.
func (s *Service) SaveStudioContent(ctx context.Context, p authz.Principal, id string, in api.StudioCvContentInput) (api.StudioCvContent, error) {
	content, levels, err := editInput(in)
	if err != nil {
		return api.StudioCvContent{}, err
	}
	var out api.StudioCvContent
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		run, err := q.LockStudioCv(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("studio CV")
		}
		if err != nil {
			return err
		}
		cand, err := s.deps.Candidates.ForCV(ctx, tx, p, run.CandidateID)
		if err != nil {
			return err
		}
		if err := s.editable(ctx, tx, run); err != nil {
			return err
		}
		now := time.Now()
		if saving(run, now) {
			return apperr.New(api.ErrorCodeSTUDIOCVSAVING, "A change to this CV is being saved: wait a moment, then edit again.")
		}
		if int(run.ContentVersion) != in.Version {
			return apperr.StaleVersion("formatted CV")
		}
		if run, err = q.StartStudioCvEdit(ctx, store.StartStudioCvEditParams{ID: id, Draft: content, DraftLevels: levels}); err != nil {
			return err
		}
		own, err := s.deps.Files.ContactsInOwnCVs(ctx, tx, run.CandidateID)
		if err != nil {
			return err
		}
		if err := layOut(ctx, tx, p.TenantID, run, in.Cv, in.BulletLevels, cand, reachOf(cand, own), false); err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "cv.edit_saving", EntityType: "candidate", EntityID: run.CandidateID, Changes: map[string]any{
			"studioCvId": id, "documentId": val(run.DocumentID), "blind": run.Blind,
		}}); err != nil {
			return err
		}
		out, err = contentOf(run, now)
		return err
	})
	return out, err
}

// layOut has a run's draft laid out by CV Studio's renderer (the AI worker),
// without anything known to reach the candidate by. earlier: HyPlug cleans a
// CV made earlier by itself, and a number that may be no phone stays in it.
func layOut(ctx context.Context, tx pgx.Tx, tenantID string, run StudioCV, cv map[string]any, levels []api.StudioCvBulletLevel, cand Candidate, reach api.StudioCvIdentity, earlier bool) error {
	job := api.CvRenderStudioJob{
		StudioCvId: run.ID, Version: int(run.ContentVersion), SavedAt: *run.DraftSince, Cv: cv, BulletLevels: cleanLevels(levels),
		Alignment: api.StudioCvAlignment(run.Alignment),
	}
	job.Reach.Set(reach)
	if earlier {
		job.Earlier = &earlier
	}
	job.Identity.SetNull()
	if run.Blind {
		job.Identity.Set(identityFor(cand))
	}
	_, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindCvRenderStudio, job)
	return err
}

// identityFor is a blind CV's candidate as the AI worker's check takes them.
func identityFor(c Candidate) api.StudioCvIdentity {
	return api.StudioCvIdentity{Name: strings.TrimSpace(c.FirstName + " " + c.LastName), Email: val(c.Email), Phone: val(c.Phone), Linkedin: val(c.LinkedIn)}
}

// saveRendered handles cv.studio_rendered: the edited CV, laid out again,
// saved in place of the one it was made from; or why not, kept with the edit.
func (s *Service) saveRendered(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.CvStudioRenderedJob
	if err := job.Decode(&r); err != nil {
		return err
	}
	q := store.New(tx)
	run, err := q.LockStudioCv(ctx, r.StudioCvId)
	if database.IsNoRows(err) {
		return nil // gone meanwhile
	}
	if err != nil {
		return err
	}
	if run.DraftSince == nil || int(run.ContentVersion) != r.Version || !run.DraftSince.Equal(r.SavedAt) {
		return nil // a repeated answer, or one to a save taken as lost and made again since
	}
	leak, err := leakOf(ctx, q, run) // laid out again to take contact details out, perhaps
	if err != nil {
		return err
	}
	fail := func(msg string) error { return notLaidOut(ctx, q, run, leak, msg) }
	encoded, err := r.DocxBase64.Get()
	if err != nil || encoded == "" {
		msg := "It could not be laid out."
		if e, err := r.Error.Get(); err == nil && e != "" {
			msg = "It was not saved: " + e
		}
		return fail(msg)
	}
	docx, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil || !strings.HasPrefix(string(docx), "PK") {
		return fail("The laid-out file could not be read.")
	}
	p := authz.System(job.TenantID)
	if err := s.editable(ctx, tx, run); err != nil {
		if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeSTUDIOCVNOTEDITABLE {
			return fail("The formatted CV was deleted meanwhile, so the change was not saved.")
		}
		return err // tried again
	}
	cand, err := s.deps.Candidates.ForCV(ctx, tx, p, run.CandidateID)
	if e, ok := apperr.As(err); database.IsNoRows(err) || (ok && e.Code == api.ErrorCodeNOTFOUND) {
		return fail("The candidate is gone.")
	}
	if err != nil {
		return err
	}
	if run.Blind {
		leaks, err := LeaksOf(docx, cand)
		if err != nil {
			return fail("The laid-out file could not be read.")
		}
		if len(leaks) > 0 { // never save it
			return fail("This blind CV would show the candidate's " + strings.Join(leaks, " and ") + ": take it out and save again.")
		}
	}
	var content []byte // what the file says, where the worker took something out of the edit
	if cv, err := r.Cv.Get(); err == nil && cv != nil {
		if content, err = json.Marshal(cv); err != nil {
			return err
		}
	}
	clean, sent := false, []byte(nil)
	if leak != nil {
		if clean, err = s.cleanNow(ctx, tx, q, leak, docx, cand); err != nil {
			return err
		}
		if leak.ours && (!clean || content == nil) { // content nil: nothing was taken out of it, so it would be found again
			return fail("It still shows the candidate's contact details.")
		}
		if clean {
			if sent, err = s.sentBefore(ctx, tx, job.TenantID, leak); err != nil {
				return err
			}
		}
	}
	actor := run.CreatedBy
	if run.EditedBy != nil {
		actor = *run.EditedBy
	}
	old := *run.DocumentID
	replace := s.deps.Documents.ReplaceFormatted
	if leak != nil && leak.ours { // no one made it now
		replace = s.deps.Documents.CleanFormatted
	}
	docID, undo, err := replace(ctx, tx, job.TenantID, actor, run.CandidateID, old, val(run.FileName), docx)
	if err != nil {
		undo()
		return err
	}
	if _, err := q.SaveStudioCvEdit(ctx, store.SaveStudioCvEditParams{ID: run.ID, DocumentID: &docID, ContentVersion: run.ContentVersion, Content: content}); err != nil {
		undo()
		return err
	}
	was, err := q.GetFormattedCv(ctx, old) // the new CV is what the old one was (blind, with the salary or not)
	if err != nil && !database.IsNoRows(err) {
		undo()
		return err
	}
	if err := q.RecordFormattedCv(ctx, store.RecordFormattedCvParams{
		DocumentID: docID, CandidateID: run.CandidateID, Blind: run.Blind || was.Blind, IncludeSalary: was.IncludeSalary, FromUpload: was.FromUpload,
	}); err != nil {
		undo()
		return err
	}
	logx.From(ctx).Info("studio cv edited", "studio_cv_id", run.ID, "document_id", docID)
	if clean {
		if err := s.cleaned(ctx, tx, q, leak, docID, sent, leak.ours && noJobLeft(run.Content, content)); err != nil {
			undo()
			return err
		}
		if leak.ours {
			return nil // no one edited it
		}
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "cv.edited", EntityType: "candidate", EntityID: run.CandidateID, Changes: map[string]any{
		"studioCvId": run.ID, "documentId": docID, "replaced": old, "blind": run.Blind,
	}})
}

// renderDead handles a cv.render_studio job given up: the edit is kept, with why.
func (s *Service) renderDead(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.CvRenderStudioJob
	if err := job.Decode(&r); err != nil {
		return nil //nolint:nilerr // an invalid job names no CV to mark
	}
	q := store.New(tx)
	run, err := q.LockStudioCv(ctx, r.StudioCvId)
	if database.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if run.DraftSince == nil || int(run.ContentVersion) != r.Version || !run.DraftSince.Equal(r.SavedAt) {
		return nil // a save made again since
	}
	leak, err := leakOf(ctx, q, run)
	if err != nil {
		return err
	}
	return notLaidOut(ctx, q, run, leak, "It could not be laid out: save again.")
}

// savedDead handles a cv.studio_rendered job given up (saving the laid-out
// file kept failing): the edit is kept, with why.
func (s *Service) savedDead(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.CvStudioRenderedJob
	if err := job.Decode(&r); err != nil {
		return nil //nolint:nilerr // an invalid job names no CV to mark
	}
	q := store.New(tx)
	run, err := q.LockStudioCv(ctx, r.StudioCvId)
	if database.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if run.DraftSince == nil || int(run.ContentVersion) != r.Version || !run.DraftSince.Equal(r.SavedAt) {
		return nil // saved, or a save made again since
	}
	leak, err := leakOf(ctx, q, run)
	if err != nil {
		return err
	}
	return notLaidOut(ctx, q, run, leak, "It was laid out but could not be saved: save again.")
}
