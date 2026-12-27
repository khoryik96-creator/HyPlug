package pipeline

// The applications JobAdder had (1.285.0): put on their jobs as they stood
// there, under JobAdder's own names for the steps, each dated as it was
// there. Until someone moves one in HyPlug it stays JobAdder's
// (as_in_jobadder): a later import may move it on, no reminder nor list of
// who waits too long counts it, and the AI does not score it by itself.
// Nothing is told of them: no automation, webhook or score starts.

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ImportedStep is one of JobAdder's own steps: its name there, the stage it
// is a kind of here, and the category it falls under where the company keeps
// that one ("": its kind's).
type ImportedStep struct{ Label, Stage, Category string }

// ImportedSteps are JobAdder's steps, kept as a stage template of that name.
type ImportedSteps struct {
	Name  string
	Steps []ImportedStep
}

// ImportedApplication is an application as JobAdder had it.
type ImportedApplication struct {
	JobID, CandidateID string
	Stage              string  // open, rejected or withdrawn
	Step               string  // the name of its step there ("" when closed)
	Note               string  // when closed: what it was called there
	Channel            *string // where it came from; nil when a recruiter added it
	AddedAt, StageAt   time.Time
}

// ImportApplication puts a candidate on a job as JobAdder had them, in the
// importer's transaction (the system's; it audits). One on the job already
// stays as they are: made is false, and id theirs. A job with no stages of
// its own and no one on it yet gets JobAdder's.
func (m *Module) ImportApplication(ctx context.Context, tx pgx.Tx, in ImportedApplication, from ImportedSteps) (id string, made bool, err error) {
	q := store.New(tx)
	find := store.FindApplicationParams{JobOrderID: in.JobID, CandidateID: in.CandidateID}
	if id, err = q.FindApplication(ctx, find); !database.IsNoRows(err) {
		return id, false, err
	}
	steps, cats, err := m.service.importedStages(ctx, tx, in.JobID, from)
	if err != nil {
		return "", false, err
	}
	at := placeOf(in, steps, cats)
	if at.Stage != Applied && !in.StageAt.After(in.AddedAt) { // the history reads in order
		in.StageAt = in.AddedAt.Add(time.Millisecond)
	}
	id, err = q.InsertImportedApplication(ctx, store.InsertImportedApplicationParams{JobOrderID: in.JobID, CandidateID: in.CandidateID,
		Stage: at.Stage, Step: at.Step, Category: at.Category, Reason: at.Reason, ReasonNote: at.ReasonNote, Channel: in.Channel,
		CreatedAt: in.AddedAt, StageChangedAt: in.StageAt})
	if database.IsNoRows(err) { // put on it meanwhile
		id, err = q.FindApplication(ctx, find)
		return id, false, err
	}
	if err != nil {
		return "", false, err
	}
	if err := q.ClearStageChanges(ctx, []string{id}); err != nil {
		return "", false, err
	}
	first := store.AddStageChangeParams{ApplicationID: id, ToStage: Applied, ToCategory: AppCategory(steps, cats, Applied, nil), ChangedAt: in.AddedAt}
	if at.Stage == Applied {
		first.ToCategory, first.ToStep = at.Category, at.Step
		return id, true, q.AddStageChange(ctx, first)
	}
	if err := q.AddStageChange(ctx, first); err != nil {
		return "", false, err
	}
	return id, true, q.AddStageChange(ctx, store.AddStageChangeParams{ApplicationID: id, FromStage: &first.ToStage, FromCategory: first.ToCategory,
		ToStage: at.Stage, ToCategory: at.Category, ToStep: at.Step, ChangedAt: in.StageAt})
}

// MoveImported moves an application on as JobAdder has it now, in the
// importer's transaction, and says whether it did: never one someone in
// HyPlug moved, took off the job, or put an interview, an offer, a
// placement or a client link on, nor to where it stood there before. Dropped
// as its candidate was merged into another on that job, it is that one's
// place there (in's candidate and job). One in the Bin is left as it is
// (binned), for once it is restored.
func (m *Module) MoveImported(ctx context.Context, tx pgx.Tx, id string, in ImportedApplication) (moved, binned bool, err error) {
	q := store.New(tx)
	err = withBinned(ctx, q, func() error {
		row, err := q.ImportedApplicationNow(ctx, store.ImportedApplicationNowParams{ID: id, JobOrderID: in.JobID, CandidateID: in.CandidateID})
		if database.IsNoRows(err) {
			return nil
		}
		id, binned = row.ID, row.Binned
		return err
	})
	if err != nil || binned {
		return false, binned, err
	}
	moved, err = m.moveImported(ctx, tx, id, in)
	return moved, false, err
}

func (m *Module) moveImported(ctx context.Context, tx pgx.Tx, id string, in ImportedApplication) (bool, error) {
	q := store.New(tx)
	row, err := q.LockApplication(ctx, id)
	if database.IsNoRows(err) || (err == nil && (row.AsInJobadder == nil || !in.StageAt.After(row.StageChangedAt))) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	for _, has := range m.service.attached {
		theirs, err := has(ctx, tx, []string{id})
		if err != nil || theirs[id] {
			return false, err
		}
	}
	js, cats, err := m.service.jobStagesAndCategories(ctx, tx, row.JobOrderID)
	if err != nil {
		return false, err
	}
	at := placeOf(in, js.Steps, cats)
	_, err = q.MoveImportedApplication(ctx, store.MoveImportedApplicationParams{ID: id, Stage: at.Stage, Step: at.Step, Category: at.Category,
		Reason: at.Reason, ReasonNote: at.ReasonNote, StageChangedAt: in.StageAt})
	if database.IsNoRows(err) {
		return false, nil
	}
	if err != nil || (at.Stage == row.Stage && same(at.Step, row.Step) && same(at.Category, row.Category)) { // only what it is called there: no move
		return err == nil, err
	}
	return true, q.DateLastStageChange(ctx, store.DateLastStageChangeParams{ApplicationID: id, ChangedAt: in.StageAt})
}

// placeOf is where an application goes on a job with steps: at the one named
// as JobAdder's step is, whatever the job has it a kind of, else at its kind.
func placeOf(in ImportedApplication, steps []Step, cats []Category) Application {
	out := Application{Stage: in.Stage}
	if IsClosed(in.Stage) {
		other := "other"
		if out.Reason = &other; in.Note != "" {
			out.ReasonNote = &in.Note
		}
		return out
	}
	if i := stepNamed(steps, in.Step); i >= 0 {
		out.Stage, out.Step = steps[i].Stage, &steps[i].Key
	}
	out.Category = AppCategory(steps, cats, out.Stage, out.Step)
	return out
}

func stepNamed(steps []Step, label string) int {
	return slices.IndexFunc(steps, func(s Step) bool { return label != "" && strings.EqualFold(s.Label, joinSpaces(label)) })
}

// importedStages are a job's stages for an application from JobAdder. A job
// that follows the company's default gets JobAdder's own steps with its
// first candidate, unless the default has them all: later ones find the job
// as it is, whatever someone made of it since.
func (s *Service) importedStages(ctx context.Context, tx pgx.Tx, jobID string, from ImportedSteps) ([]Step, []Category, error) {
	js, cats, err := s.jobStagesAndCategories(ctx, tx, jobID)
	if err != nil || js.Version > 0 || !slices.ContainsFunc(from.Steps, func(st ImportedStep) bool { return stepNamed(js.Steps, st.Label) < 0 }) {
		return js.Steps, cats, err
	}
	q := store.New(tx)
	if on, err := q.AnyoneOnJob(ctx, jobID); err != nil || on {
		return js.Steps, cats, err
	}
	template, err := importedTemplate(ctx, q, from, cats)
	if err != nil {
		return nil, nil, err
	}
	n, err := q.AddJobStagePlanOnce(ctx, store.AddJobStagePlanOnceParams{JobOrderID: jobID, TemplateID: &template.ID, Steps: template.Steps})
	if err != nil {
		return nil, nil, err
	}
	if n > 0 {
		if err := audit.Record(ctx, tx, audit.Entry{Action: "job.stages_changed", EntityType: "job", EntityID: jobID,
			Changes: map[string]any{"source": FromTemplate, "templateId": template.ID, "via": "JobAdder import"}}); err != nil {
			return nil, nil, err
		}
	}
	js, cats, err = s.jobStagesAndCategories(ctx, tx, jobID)
	return js.Steps, cats, err
}

// importedTemplate is the company's template of JobAdder's steps, made with
// the first that needs it, and as the company has it since.
func importedTemplate(ctx context.Context, q *store.Queries, from ImportedSteps, cats []Category) (store.StageTemplate, error) {
	t, err := q.StageTemplateNamed(ctx, from.Name)
	if !database.IsNoRows(err) {
		return t, err
	}
	steps := make([]Step, len(from.Steps))
	for i, st := range from.Steps {
		steps[i] = Step{Label: st.Label, Stage: st.Stage, Category: CategoryFor(cats, st.Stage, st.Category)}
	}
	steps, errs := NormalizeSteps(steps, newStepKey)
	if err := errs.Err(); err != nil {
		return t, err
	}
	raw, err := json.Marshal(steps)
	if err != nil {
		return t, err
	}
	if _, err := q.AddStageTemplateOnce(ctx, store.AddStageTemplateOnceParams{Name: from.Name, Steps: raw}); err != nil {
		return t, err
	}
	return q.StageTemplateNamed(ctx, from.Name)
}
