package companies

// Bola reads a client's benefits (1.249.0): a recruiter pastes them into
// Bola's chat or drops a file on it, the AI reads them into the agency's
// benefits template in the background, and the result waits for that
// recruiter alone (the database shows it to no one else). Nothing is saved
// to the client's benefits here: the recruiter reviews what was read in the
// Benefits form and saves it there, as any edit. The text read is never kept
// (its file goes once read), logged or put in an audit entry.

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// The AI worker downloads what to read soon after it is queued.
const readLinkTTL = 24 * time.Hour

// readFeature is where a reading's AI use counts: Bola's (the assistant's).
const readFeature = "assistant"

// TemplateItem is one item of the agency's benefits template.
type TemplateItem struct{ Key, Label, Hint string }

// BenefitsTemplate gives the agency's benefits template: the items of the
// company_benefits and pre_offer_process lists offered now, in order
// (settings module), in the caller's transaction.
type BenefitsTemplate interface {
	TemplateItems(ctx context.Context, tx pgx.Tx, list string) ([]TemplateItem, error)
}

// UseBenefitsTemplate wires where readings find the agency's benefits template.
func (m *Module) UseBenefitsTemplate(t BenefitsTemplate) { m.service.template = t }

// readKinds are the files Bola reads: the AI worker's text extraction reads them.
var readKinds = []string{filekind.PDF, filekind.DOCX, filekind.DOC, filekind.TXT,
	filekind.PNG, filekind.JPEG, filekind.TIFF, filekind.BMP, filekind.WEBP, filekind.HEIC}

// reads is what Bola is asked to read: its words, and its refusals' codes.
type reads struct {
	what, short, file          string
	unreadable, aiOff, aiLimit api.ErrorCode
}

var (
	readsBenefits = reads{what: "benefits", short: "benefits", file: "benefits", unreadable: api.ErrorCodeCOMPANYBENEFITSUNREADABLE,
		aiOff: api.ErrorCodeCOMPANYBENEFITSAIOFF, aiLimit: api.ErrorCodeCOMPANYBENEFITSAILIMIT}
	readsTerms = reads{what: "terms of business", short: "terms", file: "terms", unreadable: api.ErrorCodeCOMPANYTERMSUNREADABLE,
		aiOff: api.ErrorCodeCOMPANYTERMSAIOFF, aiLimit: api.ErrorCodeCOMPANYTERMSAILIMIT}
)

func (of reads) cannot(msg string) error { return apperr.New(of.unreadable, msg) }

// ReadInput is what to read: pasted text, or a file (its name and bytes).
type ReadInput struct {
	Text     *string
	FileName string
	Data     []byte
}

// whatToRead checks the input: text or a file Bola can read.
func whatToRead(in ReadInput, of reads) (source, contentType, name string, data []byte, err error) {
	switch {
	case in.Text != nil && len(in.Data) > 0:
		return "", "", "", nil, of.cannot("Paste the " + of.what + " or drop one file, not both.")
	case in.Text != nil:
		t := strings.TrimSpace(*in.Text)
		if t == "" {
			return "", "", "", nil, of.cannot("There is no text to read: paste the client's " + of.what + ".")
		}
		if !utf8.ValidString(t) || utf8.RuneCountInString(t) > ReadTextMax {
			return "", "", "", nil, of.cannot("The text is too long for Bola to read at once: paste at most 60,000 characters.")
		}
		return "text", filekind.TXT, of.file + ".txt", []byte(t), nil
	case len(in.Data) == 0:
		return "", "", "", nil, of.cannot("Paste the client's " + of.what + " or drop a file on Bola.")
	}
	kind, ok := filekind.Detect(in.FileName, in.Data)
	if !ok || !slices.Contains(readKinds, kind) {
		return "", "", "", nil, of.cannot("Bola reads PDF, Word (.docx or .doc), text files and pictures or screenshots: this file is none of them.")
	}
	name = strings.TrimSpace(in.FileName)
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	if name == "" {
		name = of.file
	}
	return "file", kind, clip(name, 255), in.Data, nil
}

// ReadBenefits queues the AI's reading of a client's benefits for the
// person asking (companies:read and assistant:use), with the agency's template; the reading
// and its job are committed together.
func (s *Service) ReadBenefits(ctx context.Context, p authz.Principal, companyID string, in ReadInput) (store.CompanyBenefitReading, error) {
	if !p.Can(api.PermissionAssistantUse) { // it is Bola's work, on Bola's AI allowance (the route needs companies:read)
		return store.CompanyBenefitReading{}, apperr.New(api.ErrorCodeFORBIDDEN, "Reading a client's benefits is Bola's work, and your role may not use Bola.")
	}
	source, ctype, name, data, err := whatToRead(in, readsBenefits)
	if err != nil {
		return store.CompanyBenefitReading{}, err
	}
	key := p.TenantID + "/brd_" + randomKey()
	if err := s.files.Put(key, data); err != nil {
		return store.CompanyBenefitReading{}, err
	}
	var out store.CompanyBenefitReading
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
		access, err := s.readyToRead(ctx, tx, p.TenantID, readsBenefits)
		if err != nil {
			return err
		}
		benefits, steps, err := s.templateIn(ctx, tx)
		if err != nil {
			return err
		}
		saved, err := s.benefitsIn(ctx, tx, companyID)
		if err != nil {
			return err
		}
		if forgotten, err = q.ForgetOldBenefitReadings(ctx); err != nil {
			return err
		}
		var fileName *string
		if source == "file" {
			fileName = &name
		}
		out, err = q.InsertBenefitReading(ctx, store.InsertBenefitReadingParams{
			CompanyID: companyID, Source: source, FileName: fileName, StorageKey: &key, Items: int32(len(benefits) + len(steps)), //nolint:gosec // a short list
		})
		if err != nil {
			return err
		}
		grades := saved.Grades
		if grades == nil {
			grades = []string{}
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindCompanyReadBenefits, api.CompanyReadBenefitsJob{
			ReadingId: out.ID, CompanyName: names[0].Name, DownloadUrl: s.files.SignedURL(key, readLinkTTL),
			ContentType: ctype, FileName: name, SizeBytes: int64(len(data)),
			Benefits: templateToAPI(benefits), PreOffer: templateToAPI(steps), Grades: grades, Ai: access,
		}); err != nil {
			return err
		}
		// That Bola read a benefits document, never what it says.
		changes := map[string]any{"readingId": out.ID, "source": source}
		if fileName != nil {
			changes["fileName"] = name
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "company.benefits_read", EntityType: "company", EntityID: companyID, Changes: changes})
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

// readyToRead is the company's AI provider when it is on and Bola's
// allowance (this month's, today's and its own) is not used up.
func (s *Service) readyToRead(ctx context.Context, tx pgx.Tx, tenantID string, of reads) (*api.AiAccess, error) {
	if s.ai == nil {
		return nil, apperr.New(of.aiOff, "Bola reads "+of.what+" with the AI, and the AI is off: no AI provider is set up.")
	}
	access, on, err := s.ai.Access(ctx, tx)
	if err != nil {
		return nil, err
	}
	if !on {
		return nil, apperr.New(of.aiOff, "Bola reads "+of.what+" with the AI, and the AI is off: no AI provider is set up.")
	}
	left, err := s.ai.Remaining(ctx, tx, tenantID, readFeature)
	if err != nil {
		return nil, err
	}
	if left <= 0 {
		return nil, apperr.New(of.aiLimit, "The AI allowance (this month's, today's, or Bola's own in Settings › AI usage) is used up, so Bola cannot read these "+of.short+" now. Try again tomorrow or next month.")
	}
	return access, nil
}

// templateIn is the agency's benefits template: its benefits and pre-offer steps.
func (s *Service) templateIn(ctx context.Context, tx pgx.Tx) (benefits, steps []TemplateItem, err error) {
	if s.template == nil {
		return nil, nil, nil
	}
	if benefits, err = s.template.TemplateItems(ctx, tx, "company_benefits"); err != nil {
		return nil, nil, err
	}
	steps, err = s.template.TemplateItems(ctx, tx, "pre_offer_process")
	return benefits, steps, err
}

func templateToAPI(items []TemplateItem) []api.CompanyBenefitsTemplateItem {
	out := make([]api.CompanyBenefitsTemplateItem, len(items))
	for i, it := range items {
		out[i] = api.CompanyBenefitsTemplateItem{Key: it.Key, Label: it.Label}
		if it.Hint != "" {
			hint := it.Hint
			out[i].Hint = &hint
		}
	}
	return out
}

// BenefitsReading returns one of the person's own readings (another's is not found).
func (s *Service) BenefitsReading(ctx context.Context, p authz.Principal, companyID, id string) (store.CompanyBenefitReading, error) {
	var out store.CompanyBenefitReading
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = store.New(tx).GetBenefitReading(ctx, store.GetBenefitReadingParams{ID: id, CompanyID: companyID})
		if database.IsNoRows(err) {
			return apperr.NotFound("reading")
		}
		return err
	})
	return out, err
}

// benefitsRead handles company.benefits_read: what the AI read, cleaned and
// kept for its asker (once: a delivery again changes nothing), the file read
// deleted, the tokens counted either way.
func (s *Service) benefitsRead(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.CompanyBenefitsReadJob
	if err := job.Decode(&r); err != nil {
		return err
	}
	params := store.SaveBenefitReadingParams{
		ID: r.ReadingId, Status: "done",
		InputTokens: int32(min(max(r.InputTokens, 0), 1<<30)), OutputTokens: int32(min(max(r.OutputTokens, 0), 1<<30)), //nolint:gosec // capped
	}
	if v, err := r.Model.Get(); err == nil && v != "" {
		params.Model = clipPtr(v, 200)
	}
	if v, err := r.Error.Get(); r.Status == api.CompanyBenefitsReadJobStatusFailed || (err == nil && v != "") {
		if v == "" {
			v = "Bola could not read these benefits."
		}
		params.Status, params.Error = "failed", clipPtr(v, 1000)
	} else {
		benefits, steps, err := s.templateIn(ctx, tx)
		if err != nil {
			return err
		}
		read, err := json.Marshal(CleanBenefitsRead(readFromAPI(r), keysOf(benefits), keysOf(steps)))
		if err != nil {
			return err
		}
		params.Result = read
	}
	row, err := store.New(tx).SaveBenefitReading(ctx, params)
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

func keysOf(items []TemplateItem) map[string]bool {
	out := make(map[string]bool, len(items))
	for _, it := range items {
		out[it.Key] = true
	}
	return out
}

// readFromAPI is the worker's reading as the domain has it.
func readFromAPI(r api.CompanyBenefitsReadJob) BenefitsRead {
	out := BenefitsRead{Grades: r.Grades, NotPlaced: r.NotPlaced}
	if r.CheckThese != nil {
		out.CheckThese = *r.CheckThese
	}
	for _, b := range r.Benefits {
		x := FoundBenefit{Key: b.Key, Value: valueOf(b.Value), Remarks: valueOf(b.Remarks)}
		if b.ByGrade != nil {
			for _, g := range *b.ByGrade {
				x.ByGrade = append(x.ByGrade, GradeValue(g))
			}
		}
		out.Benefits = append(out.Benefits, x)
	}
	for _, st := range r.PreOffer {
		out.PreOffer = append(out.PreOffer, FoundStep{Key: st.Key, Applies: valueOf(st.Applies), Remarks: valueOf(st.Remarks)})
	}
	return out
}

// DeadJobHandlers end a reading whose job was given up (the AI worker's
// reading, or the saving of what it read): failed, its file gone, and
// waiting no longer (the chat stops asking). No tokens are counted: none
// were reported.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindCompanyReadBenefits: m.service.readingDied, api.JobKindCompanyBenefitsRead: m.service.readingDied,
		api.JobKindCompanyReadTerms: m.service.termsReadingDied, api.JobKindCompanyTermsRead: m.service.termsReadingDied}
}

func (s *Service) readingDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var j struct {
		ReadingID string `json:"readingId"`
	}
	if err := job.Decode(&j); err != nil || j.ReadingID == "" {
		return nil //nolint:nilerr // an unreadable job names no reading
	}
	why := "Bola could not read these benefits: the reading stopped before it finished. Try again."
	row, err := store.New(tx).SaveBenefitReading(ctx, store.SaveBenefitReadingParams{ID: j.ReadingID, Status: "failed", Error: &why})
	if database.IsNoRows(err) {
		return nil // read already, or gone with its company
	}
	if err != nil {
		return err
	}
	s.forgetRead(ctx, row.ReadKey)
	return nil
}
