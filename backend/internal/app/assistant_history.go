package app

// What the assistant's Catch me up reads (1.189.0): a candidate's or a job's
// history since a moment that is not sensitive, from the notes, pipeline,
// interviews, shortlists and automations modules, each only as far as the
// user's permissions go and in their transaction (so the database's
// candidate scope applies too).

import (
	"cmp"
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// assistantHistory reads modules made after the assistant (shortlists,
// automations), so it holds them all.
type assistantHistory struct{ m *Modules }

// Most of each kind read; the assistant keeps the newest it needs.
const (
	historyNotes      = 50
	historyReplies    = 50
	historyMoves      = 60
	historyInterviews = 30
)

func (a assistantHistory) CatchUp(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID string, since time.Time) (assistant.History, error) {
	h := assistant.History{NotRead: assistant.Kinds{
		Notes: !p.Can(api.PermissionNotesRead), Moves: !p.Can(api.PermissionPipelineRead),
		Interviews:    !p.Can(api.PermissionPipelineRead) || !p.Can(api.PermissionInterviewsRead),
		ClientAnswers: !p.Can(api.PermissionPipelineRead) || !p.Can(api.PermissionShortlistsShare),
		Tasks:         !p.Can(api.PermissionAutomationsTasksRead),
	}}
	if !h.NotRead.Notes {
		notes, err := a.m.Notes.RecentPlain(ctx, tx, subjectType, subjectID, since, historyNotes)
		if err != nil {
			return h, err
		}
		for _, n := range notes {
			h.Notes = append(h.Notes, assistant.HistoryNote{Kind: n.Kind, Body: n.Body, At: n.At, Outcome: n.Outcome})
		}
		replies, err := a.m.Notes.RecentReplies(ctx, tx, subjectType, subjectID, since, historyReplies)
		if err != nil {
			return h, err
		}
		for _, r := range replies {
			h.Replies = append(h.Replies, assistant.HistoryReply{NoteKind: r.NoteKind, Body: r.Body, At: r.At})
		}
	}
	candidateID, jobID := subjectID, ""
	if subjectType == "job" {
		candidateID, jobID = "", subjectID
	}
	var apps []pipeline.Brief
	if jobID != "" || !h.NotRead.Moves {
		var err error
		if apps, err = a.m.Pipeline.BriefsOf(ctx, tx, candidateID, jobID); err != nil {
			return h, err
		}
	}
	// A job's candidates are taken out of what the AI sees (their notes may
	// name them) whether or not the asker may see its pipeline.
	for _, b := range apps {
		if jobID != "" {
			h.People = append(h.People, assistant.Person{ID: b.CandidateID, Name: b.CandidateName})
		}
	}
	if h.NotRead.Moves {
		return h, a.tasks(ctx, tx, p, subjectType, subjectID, nil, &h)
	}
	byID := make(map[string]pipeline.Brief, len(apps))
	ids := make([]string, 0, len(apps))
	for _, b := range apps {
		byID[b.ID], ids = b, append(ids, b.ID)
	}
	onJob := func(id string) assistant.OnJob {
		b := byID[id]
		return assistant.OnJob{ApplicationID: id, CandidateID: b.CandidateID, CandidateName: b.CandidateName, JobTitle: b.JobTitle, CompanyName: b.CompanyName}
	}
	moves, err := a.m.Pipeline.MovesSince(ctx, tx, candidateID, jobID, since, historyMoves)
	if err != nil {
		return h, err
	}
	for _, mv := range moves {
		h.Moves = append(h.Moves, assistant.HistoryMove{
			OnJob: assistant.OnJob{ApplicationID: mv.ApplicationID, CandidateID: mv.CandidateID, CandidateName: mv.CandidateName, JobTitle: mv.JobTitle, CompanyName: mv.CompanyName},
			From:  mv.From, To: mv.To, FromStepName: mv.FromStepName, ToStepName: mv.ToStepName, At: mv.At,
		})
	}
	if !h.NotRead.Interviews {
		views, err := a.m.Interviews.OnApplicationsSince(ctx, tx, p, ids, since, historyInterviews)
		if err != nil {
			return h, err
		}
		for _, v := range views {
			iv := assistant.HistoryInterview{OnJob: onJob(v.App.ID), Title: v.Details.Title, StartsAt: v.Details.StartsAt, Status: v.Details.Status}
			for _, f := range v.Feedback { // only what the user may see of it
				iv.Feedback = append(iv.Feedback, assistant.HistoryFeedback{Recommendation: f.Recommendation, Comments: f.Comments, At: f.SubmittedAt})
			}
			h.Interviews = append(h.Interviews, iv)
		}
	}
	if !h.NotRead.ClientAnswers && len(apps) > 0 {
		var jobs []string
		for _, b := range apps {
			if !slices.Contains(jobs, b.JobID) {
				jobs = append(jobs, b.JobID)
			}
		}
		byMaker, err := a.m.Shortlists.AnswersOnJobsBy(ctx, tx, jobs, "", since) // everyone's links
		if err != nil {
			return h, err
		}
		for _, answers := range byMaker {
			for _, ans := range answers {
				// An answer the client took back since (Decision "") is not an answer.
				if _, ok := byID[ans.ApplicationID]; ok && ans.Decision != "" {
					h.ClientAnswers = append(h.ClientAnswers, assistant.HistoryClientAnswer{OnJob: onJob(ans.ApplicationID), Decision: ans.Decision, Comment: ans.Comment, At: ans.At})
				}
			}
		}
		slices.SortFunc(h.ClientAnswers, func(x, y assistant.HistoryClientAnswer) int { return y.At.Compare(x.At) })
	}
	return h, a.tasks(ctx, tx, p, subjectType, subjectID, byID, &h)
}

// tasks adds the user's own open tasks on the record: a note's reminders on
// it, and tasks about its applications (soonest due first).
func (a assistantHistory) tasks(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID string, apps map[string]pipeline.Brief, h *assistant.History) error {
	if h.NotRead.Tasks {
		return nil
	}
	tasks, err := a.m.Automations.OpenTasks(ctx, tx, p.UserID)
	if err != nil {
		return err
	}
	for _, t := range tasks {
		_, onApp := apps[deref(t.ApplicationID)]
		onRecord := deref(t.SubjectType) == subjectType && deref(t.SubjectID) == subjectID
		if onApp || onRecord {
			h.Tasks = append(h.Tasks, assistant.HistoryTask{Title: t.Title, DueOn: t.DueOn})
		}
	}
	slices.SortStableFunc(h.Tasks, func(x, y assistant.HistoryTask) int { return cmp.Compare(x.DueOn.Unix(), y.DueOn.Unix()) })
	return nil
}
