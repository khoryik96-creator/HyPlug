package app

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
)

// jobadderApplications puts people on jobs as JobAdder had them (1.286.0),
// in the pipeline module, under JobAdder's own steps.
type jobadderApplications struct{ p *pipeline.Module }

func (j jobadderApplications) Put(ctx context.Context, tx pgx.Tx, in jobadder.ApplicationIn) (string, bool, error) {
	from := pipeline.ImportedSteps{Name: jobadder.StepsName}
	for _, s := range jobadder.ApplicationSteps() {
		from.Steps = append(from.Steps, pipeline.ImportedStep{Label: s.Label, Stage: s.Stage, Category: s.Round})
	}
	return j.p.ImportApplication(ctx, tx, importedApplication(in), from)
}

func (j jobadderApplications) Move(ctx context.Context, tx pgx.Tx, id string, in jobadder.ApplicationIn) (moved, binned bool, err error) {
	return j.p.MoveImported(ctx, tx, id, importedApplication(in))
}

func (j jobadderApplications) JobsOf(ctx context.Context, tx pgx.Tx, candidateID string) ([]string, error) {
	on, err := j.p.ApplicationsOf(ctx, tx, []string{candidateID}, nil)
	out := make([]string, len(on))
	for i, l := range on {
		out[i] = l.JobID
	}
	return out, err
}

func importedApplication(in jobadder.ApplicationIn) pipeline.ImportedApplication {
	return pipeline.ImportedApplication{JobID: in.JobID, CandidateID: in.CandidateID, Stage: in.Stage, Step: in.Step, Note: in.Note,
		Channel: in.Channel, AddedAt: in.AddedAt, StageAt: in.StageAt}
}
