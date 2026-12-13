package documents

// The CV reader learns from corrections (1.194.0), from every company on
// the server. A training run (weekly, or hp cv-learn) gathers, company by
// company, the CVs a person reviewed (corrected or flagged: CV readings
// corrected) and the values their candidates hold now, which a person set
// or kept: the examples. Not those who withdrew consent, nothing in the
// Bin, never salary (the text goes without salary figures, and salary is
// never a field). The AI worker reads them in batches (cv_reader.features)
// and sends back numbers only, kept in cv_reader_batch; once every batch is
// in, they go back to it to be fitted (cv_reader.fit), and the weights come
// back (cv_reader.fitted) to be kept for the whole server in
// cv_reader_model, numbers only (learned_model.go). Each CV reading then
// brings the newest weights, when they are in use.

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"regexp"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

const (
	// LearnMinCorrections is how many corrections (every company's) the
	// learned scorer must be trained on before readings use it.
	LearnMinCorrections = 200
	// learnPerCompany is how many reviewed CVs of a company a run learns from at most (the newest).
	learnPerCompany = 2000
	// learnMaxCVs is how many a run learns from at most, every company's (each
	// an equal share): its numbers are fitted in one job, in the AI worker's memory.
	learnMaxCVs = 5000
	// learnBatch is how many CVs one cv_reader.features job reads.
	learnBatch = 50
	// learnTextLimit is how much of a CV's text an example sends (characters).
	learnTextLimit = 200000
)

// Who started a training run.
const (
	LearnWeekly = "weekly"
	LearnByHand = "hp cv-learn"
)

// learnFields are the CV read fields the scorer learns, by its own names.
var learnFields = map[string]string{
	"name": "fullName", "email": "email", "phone": "phone", "location": "location",
	"nationality": "nationality", "residenceCountry": "residenceCountry",
}

// HoldsWorkAuthorization is the key of a candidate's work authorization
// ("status" or "status/basis") among the values they hold (WorkPassOf).
const HoldsWorkAuthorization = "workAuthorization"

var isoCountry = regexp.MustCompile(`^[A-Z]{2}$`)

// LearningCV is a CV a person reviewed: its text and the fields corrected on it.
type LearningCV struct {
	DocumentID, CandidateID, Text, FileName string
	Corrected                               []string
}

// LearningTenants are the companies with corrections (ids only), and how
// many corrections of the fields the scorer learns they have in all.
func LearningTenants(ctx context.Context, db store.DBTX) ([]string, int, error) {
	rows, err := store.New(db).LearningTenants(ctx)
	ids, total := make([]string, 0, len(rows)), 0
	for _, r := range rows {
		ids = append(ids, r.TenantID)
		total += int(r.Corrections)
	}
	return ids, total, err
}

// LearnPerCompany is how many of each company's reviewed CVs a run learns
// from, with this many companies.
func LearnPerCompany(companies int) int {
	return min(learnPerCompany, max(1, learnMaxCVs/max(companies, 1)))
}

// LearningCVs are tx's company's reviewed CVs, the newest limit.
func LearningCVs(ctx context.Context, tx pgx.Tx, limit int) ([]LearningCV, error) {
	rows, err := store.New(tx).LearningCVs(ctx, int32(min(limit, learnPerCompany)))
	out := make([]LearningCV, 0, len(rows))
	for _, r := range rows {
		out = append(out, LearningCV{DocumentID: r.ID, CandidateID: r.CandidateID, Text: r.ExtractedText, FileName: r.FileName, Corrected: r.Corrected})
	}
	return out, err
}

// WorkPassOf is the pass a work authorization a person set rests on (rp_t,
// spouse_visa, permanent_resident), "none" for a citizen or one who needs a
// visa, and "" when it cannot be told (another basis, or none set).
func WorkPassOf(authorization string) string {
	switch authorization {
	case "local", "requires_visa":
		return "none"
	case "expat_eligible/rp_t", "expat_eligible/spouse_visa", "expat_eligible/permanent_resident":
		return authorization[len("expat_eligible/"):]
	}
	return ""
}

// LearningExample is a reviewed CV as a training example (group: its
// number in the run): the values its candidate holds now (holds, by CV read
// field) for the fields the scorer learns, and how many of them a person
// corrected. ok is false when it has none of them.
func LearningExample(cv LearningCV, holds map[string]string, group int) (ex api.CvReaderExample, corrections int, ok bool) {
	text := redact.WithoutSalary(cv.Text) // never salary
	if r := []rune(text); len(r) > learnTextLimit {
		text = string(r[:learnTextLimit])
	}
	ex = api.CvReaderExample{Group: group, Text: text}
	if name := []rune(cv.FileName); len(name) > 0 {
		short := string(name[:min(len(name), 255)])
		ex.FileName = &short
	}
	set := func(field string) *string {
		v := holds[field]
		if v == "" || len([]rune(v)) > 300 || ((field == "nationality" || field == "residenceCountry") && !isoCountry.MatchString(v)) {
			return nil
		}
		ok = true
		for _, c := range cv.Corrected {
			if c == field {
				corrections++
			}
		}
		return &v
	}
	ex.Right = api.CvReaderRight{FullName: set("name"), Email: set("email"), Phone: set("phone"), Location: set("location"),
		Nationality: set("nationality"), ResidenceCountry: set("residenceCountry")}
	if pass := WorkPassOf(holds[HoldsWorkAuthorization]); pass != "" {
		p := api.CvReaderRightWorkPass(pass)
		ex.Right.WorkPass, ok = &p, true
	}
	return ex, corrections, ok
}

// QueueLearnBatches queues tx's company's examples (tenantID) for run, as
// batches numbered from first; it returns how many batches.
func QueueLearnBatches(ctx context.Context, tx pgx.Tx, tenantID, run string, first int, examples []api.CvReaderExample) (int, error) {
	n := 0
	for start := 0; start < len(examples); start += learnBatch {
		job := api.CvReaderFeaturesJob{RunId: run, Batch: first + n, Examples: examples[start:min(start+learnBatch, len(examples))]}
		if _, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindCvReaderFeatures, job); err != nil {
			return n, err
		}
		n++
	}
	if len(examples) == 0 {
		return 0, nil
	}
	// Counts only: which CVs is not kept here either.
	return n, audit.Record(ctx, tx, audit.Entry{Action: "document.learning_queued", EntityType: "tenant", EntityID: tenantID,
		Changes: map[string]any{"cvs": len(examples), "run": run}})
}

// StartLearning starts a training run in tx (scoped to any company): by
// LearnWeekly only when none started in the last week (else ""), by hand
// always. Runs left unfinished a day are given up first.
func StartLearning(ctx context.Context, tx pgx.Tx, by string, minCorrections int) (string, error) {
	q := store.New(tx)
	if err := q.LockLearning(ctx); err != nil {
		return "", err
	}
	if err := q.GiveUpStaleLearning(ctx); err != nil {
		return "", err
	}
	if err := q.ForgetFinishedLearning(ctx); err != nil {
		return "", err
	}
	if by == LearnWeekly {
		due, err := q.LearningDue(ctx)
		if err != nil || !due {
			return "", err
		}
	}
	run := rand.Text()
	return run, q.InsertLearningRun(ctx, store.InsertLearningRunParams{ID: run, StartedBy: by, MinCorrections: int32(min(minCorrections, 1<<30))}) //nolint:gosec // capped
}

// LearningQueued says a run has queued all its batches (in tx, scoped to
// tenantID): with none, it ends there; with every batch already back, its
// fit is queued now.
func LearningQueued(ctx context.Context, tx pgx.Tx, tenantID, run string, batches, examples, corrections int) error {
	q := store.New(tx)
	if err := q.SetLearningQueued(ctx, store.SetLearningQueuedParams{ID: run, Batches: ptr32(batches), Examples: int32(min(examples, 1<<30)), //nolint:gosec // capped
		Corrections: int32(min(corrections, 1<<30))}); err != nil { //nolint:gosec // capped
		return err
	}
	if batches == 0 {
		return q.FinishLearningRun(ctx, store.FinishLearningRunParams{ID: run})
	}
	return queueFitWhenAllIn(ctx, tx, tenantID, run)
}

func ptr32(n int) *int32 {
	v := int32(min(n, 1<<30)) //nolint:gosec // capped
	return &v
}

// saveLearnBatch handles cv_reader.featured: a batch's numbers kept for its run.
func (s *Service) saveLearnBatch(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var result api.CvReaderFeaturedJob
	if err := job.Decode(&result); err != nil {
		return err
	}
	q := store.New(tx)
	run, err := q.LockLearningRun(ctx, result.RunId)
	if database.IsNoRows(err) || (err == nil && run.FinishedAt != nil) {
		logx.From(ctx).Info("a training batch came back after its run ended; dropped", "run", result.RunId)
		return nil
	}
	if err != nil {
		return err
	}
	rows, err := json.Marshal(result.Rows) // numbers and true/false only (the table refuses text)
	if err != nil {
		return err
	}
	if err := q.SaveLearningBatch(ctx, store.SaveLearningBatchParams{RunID: run.ID, Batch: int32(min(result.Batch, 1<<30)), Features: result.Features, Rows: rows}); err != nil { //nolint:gosec // capped
		return err
	}
	return queueFitWhenAllIn(ctx, tx, job.TenantID, run.ID)
}

// queueFitWhenAllIn queues a run's fit (in tenantID's queue) once its
// batches are all queued and back: every batch's numbers together.
func queueFitWhenAllIn(ctx context.Context, tx pgx.Tx, tenantID, runID string) error {
	q := store.New(tx)
	run, err := q.LockLearningRun(ctx, runID)
	if err != nil {
		return err
	}
	if run.Batches == nil || run.FitQueuedAt != nil || run.FinishedAt != nil {
		return nil
	}
	in, err := q.CountLearningBatches(ctx, runID)
	if err != nil || in < *run.Batches {
		return err
	}
	batches, err := q.LearningBatches(ctx, runID)
	if err != nil {
		return err
	}
	fit := api.CvReaderFitJob{RunId: runID}
	for _, b := range batches {
		var rows api.CvReaderRowsByField
		if err := json.Unmarshal(b.Rows, &rows); err != nil {
			return err
		}
		if fit.Features == "" {
			fit.Features = b.Features
		}
		if b.Features != fit.Features { // a worker of another version read this batch: not comparable
			continue
		}
		appendRows(&fit.Rows, rows)
	}
	if fit.Features == "" {
		return q.FinishLearningRun(ctx, store.FinishLearningRunParams{ID: runID})
	}
	if _, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindCvReaderFit, fit); err != nil {
		return err
	}
	return q.MarkLearningFitQueued(ctx, runID)
}

func appendRows(to *api.CvReaderRowsByField, from api.CvReaderRowsByField) {
	join := func(a **[]api.CvReaderRow, b *[]api.CvReaderRow) {
		if b == nil || len(*b) == 0 {
			return
		}
		if *a == nil {
			v := []api.CvReaderRow{}
			*a = &v
		}
		**a = append(**a, *b...)
	}
	join(&to.FullName, from.FullName)
	join(&to.Email, from.Email)
	join(&to.Phone, from.Phone)
	join(&to.Location, from.Location)
	join(&to.Nationality, from.Nationality)
	join(&to.ResidenceCountry, from.ResidenceCountry)
	join(&to.WorkPass, from.WorkPass)
}

// LearningRun is how far a training run is (hp cv-learn waits on it).
type LearningRun struct {
	Batches, BatchesIn, Examples, Corrections int
	Queued, Finished                          bool
	Version                                   int // the learned scorer it made (0: none)
	MinCorrections                            int
	Active                                    bool           // its scorer is the one readings use
	Fields                                    []LearnedField // how each field's weights did on the CVs held out
}

// LearnedField is how one field's weights did: counts only.
type LearnedField struct {
	Field                                       string
	Examples, HeldOut, LearnedRight, FixedRight int
	Use                                         bool
}

// LearningRunState is how far run is, in tx (any company's).
func LearningRunState(ctx context.Context, tx pgx.Tx, run string) (LearningRun, error) {
	r, err := store.New(tx).LearningRun(ctx, run)
	if err != nil {
		return LearningRun{}, err
	}
	out := LearningRun{BatchesIn: int(r.BatchesIn), Examples: int(r.Examples), Corrections: int(r.Corrections),
		Queued: r.Batches != nil, Finished: r.FinishedAt != nil}
	if r.Batches != nil {
		out.Batches = int(*r.Batches)
	}
	out.MinCorrections = int(r.MinCorrections)
	if r.Version == nil {
		return out, nil
	}
	out.Version = int(*r.Version)
	model, err := store.New(tx).NewestLearnedModel(ctx)
	if err != nil {
		return out, err
	}
	if model.Version != *r.Version {
		return out, nil // a newer run's scorer since: this one's fields are not kept apart
	}
	var fits api.CvReaderFitByField
	if json.Unmarshal(model.Fields, &fits) != nil {
		return out, nil
	}
	out.Active = model.Active
	for _, name := range learnedFieldOrder {
		if f := fieldFits(fits)[name]; f != nil {
			out.Fields = append(out.Fields, LearnedField{Field: name, Examples: f.Examples, HeldOut: f.HeldOut,
				LearnedRight: f.LearnedRight, FixedRight: f.FixedRight, Use: f.Use})
		}
	}
	return out, nil
}

// learnedFieldOrder is the order hp cv-learn prints the fields in.
var learnedFieldOrder = []string{"fullName", "email", "phone", "location", "nationality", "residenceCountry", "workPass"}
