package app

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/automations"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/bin"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/placements"
)

// binDeps gives the Bin the modules that own the records it hides, restores and deletes.
func binDeps(m *Modules, deleteFile func(string) error) bin.Deps {
	return bin.Deps{
		DeleteFile: deleteFile, Users: m.Identity,
		Candidates: m.Candidates, Contacts: m.Contacts, Companies: m.Companies, Jobs: m.Jobs,
		Pipeline: binPipeline{m.Pipeline, m.Placements, m.Assistant, m},
		Files:    binFiles{m.Documents, m.Notes, m.Assistant, m.Automations, m},
		Webhooks: m.Integrations,
		AuditLog: binAuditLog{m},
		Taken: func(err error) bool {
			return errors.Is(err, candidates.ErrEmailTaken) || errors.Is(err, contacts.ErrEmailTaken) || errors.Is(err, companies.ErrNameTaken)
		},
	}
}

type binPipeline struct {
	pipeline   *pipeline.Module
	placements *placements.Module
	assistant  *assistant.Module
	modules    *Modules // interviews and calendars, wired after the Bin
}

func (a binPipeline) ApplicationsOf(ctx context.Context, tx pgx.Tx, candidateIDs, jobIDs []string) ([]bin.Application, error) {
	got, err := a.pipeline.ApplicationsOf(ctx, tx, candidateIDs, jobIDs)
	out := make([]bin.Application, len(got))
	for i, g := range got {
		out[i] = bin.Application{ID: g.ID, CandidateID: g.CandidateID, JobID: g.JobID}
	}
	return out, err
}

func (a binPipeline) Placed(ctx context.Context, tx pgx.Tx, ids []string) (int, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	on, err := a.placements.OnApplications(ctx, tx, ids)
	return len(on), err
}

func (a binPipeline) PlacedOnJobs(ctx context.Context, tx pgx.Tx, tenantID string, jobIDs []string) (int, error) {
	return a.placements.ImportedOnJobs(ctx, tx, tenantID, jobIDs)
}

func (a binPipeline) SetBinned(ctx context.Context, tx pgx.Tx, ids []string, binned bool) error {
	if len(ids) == 0 {
		return nil
	}
	return a.pipeline.SetBinned(ctx, tx, ids, binned)
}

func (a binPipeline) Purge(ctx context.Context, tx pgx.Tx, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	if err := a.assistant.Forget(ctx, tx, "application", ids); err != nil {
		return err
	}
	// Their interviews go with them: Outlook invitations are cancelled, and
	// the candidate's address no longer kept for them.
	interviewIDs, err := a.modules.Interviews.IDsOnApplications(ctx, tx, ids)
	if err != nil {
		return err
	}
	if err := a.modules.Calendars.InterviewsDeleted(ctx, tx, interviewIDs); err != nil {
		return err
	}
	return a.pipeline.Purge(ctx, tx, ids)
}

type binFiles struct {
	*documents.Module
	notes       *notes.Module
	assistant   *assistant.Module
	automations *automations.Module // the reminders of the notes (/date) go with them
	modules     *Modules            // the JobAdder archive, the calendars and the attachments, wired after the Bin
}

// PurgeCandidate deletes a candidate's CVs for good, and the JobAdder
// archive's records of them, whether they were brought in from it (1.196.0)
// or not (1.262.0), so a person deleted for good is neither found again
// there nor brought in again: the stored files of both to remove.
func (a binFiles) PurgeCandidate(ctx context.Context, tx pgx.Tx, candidateID string) ([]string, error) {
	keys, err := a.Module.PurgeCandidate(ctx, tx, candidateID)
	if err != nil {
		return nil, err
	}
	archived, err := a.modules.Jobadder.ForgetCandidate(ctx, tx, candidateID)
	return append(keys, archived...), err
}

func (a binFiles) DeleteNotes(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) error {
	if subjectType == "candidate" || subjectType == "job" { // what the AI said about them goes too
		if err := a.assistant.Forget(ctx, tx, subjectType, ids); err != nil {
			return err
		}
	}
	if err := a.automations.DeleteFor(ctx, tx, subjectType, ids); err != nil {
		return err
	}
	deleted, err := a.notes.DeleteFor(ctx, tx, subjectType, ids)
	if err != nil {
		return err
	}
	return a.modules.Calendars.NotesDeleted(ctx, tx, deleted...) // the placeholders of Bola's reminders on them (1.253.13)
}

// DeleteAttachments deletes the files kept with contacts or jobs (1.303.0),
// and first those the JobAdder archive has of them, or of companies: an
// import giving them theirs just then is waited for.
func (a binFiles) DeleteAttachments(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) ([]string, error) {
	keys, err := a.modules.Jobadder.ForgetRecordFiles(ctx, tx, subjectType, ids)
	if err != nil {
		return nil, err
	}
	kept, err := a.modules.Attachments.DeleteFor(ctx, tx, subjectType, ids)
	return append(keys, kept...), err
}

// binAuditLog reaches the audit log module, made after the Bin.
type binAuditLog struct{ m *Modules }

func (a binAuditLog) EraseCandidateTrail(ctx context.Context, tx pgx.Tx, candidateID string) ([]string, error) {
	return a.m.AuditLog.EraseCandidateTrail(ctx, tx, candidateID)
}
