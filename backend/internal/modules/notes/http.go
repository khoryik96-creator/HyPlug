package notes

import (
	"context"
	"math"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP implements the notes operations of the contract.
type HTTP struct{ svc *Service }

// ListNotes handles GET /v1/notes.
func (h *HTTP) ListNotes(ctx context.Context, req api.ListNotesRequestObject) (api.ListNotesResponseObject, error) {
	notes, hidden, err := h.svc.List(ctx, authz.MustFromContext(ctx), string(req.Params.SubjectType), req.Params.SubjectId)
	if err != nil {
		return nil, err
	}
	out := api.ListNotes200JSONResponse{Items: make([]api.Note, len(notes)), HiddenSensitive: hidden}
	for i, n := range notes {
		out.Items[i] = withFile(toAPI(n), n)
	}
	return out, nil
}

// CreateNote handles POST /v1/notes.
func (h *HTTP) CreateNote(ctx context.Context, req api.CreateNoteRequestObject) (api.CreateNoteResponseObject, error) {
	b := req.Body
	d := Draft{SubjectType: string(b.SubjectType), SubjectID: b.SubjectId, Body: b.Body}
	if b.SaveKey != nil {
		d.SaveKey = *b.SaveKey
	}
	if b.Kind != nil {
		d.Kind = string(*b.Kind)
	}
	if b.Sensitive != nil {
		d.Sensitive = *b.Sensitive
	}
	if b.Mentions != nil {
		d.Mentions = *b.Mentions
	}
	if b.Attendees != nil {
		d.Attendees = *b.Attendees
	}
	if b.Outcome != nil {
		d.Outcome = string(*b.Outcome)
	}
	if b.JobBrief != nil {
		d.JobBrief = *b.JobBrief
	}
	if b.Reminders != nil {
		for _, day := range *b.Reminders {
			d.Reminders = append(d.Reminders, day.Time)
		}
	}
	transcript := ""
	if b.Transcript != nil {
		transcript = *b.Transcript
	}
	n, err := h.svc.Create(ctx, authz.MustFromContext(ctx), d, transcript)
	if err != nil {
		return nil, err
	}
	return api.CreateNote201JSONResponse(toAPI(n)), nil
}

// DeleteNote handles DELETE /v1/notes/{noteId}.
func (h *HTTP) DeleteNote(ctx context.Context, req api.DeleteNoteRequestObject) (api.DeleteNoteResponseObject, error) {
	if err := h.svc.Delete(ctx, authz.MustFromContext(ctx), req.NoteId); err != nil {
		return nil, err
	}
	return api.DeleteNote204Response{}, nil
}

// ListActivity handles GET /v1/activity.
func (h *HTTP) ListActivity(ctx context.Context, req api.ListActivityRequestObject) (api.ListActivityResponseObject, error) {
	entries, err := h.svc.Activity(ctx, authz.MustFromContext(ctx), string(req.Params.EntityType), req.Params.EntityId)
	if err != nil {
		return nil, err
	}
	out := api.ListActivity200JSONResponse{Items: make([]api.ActivityEntry, len(entries))}
	for i, e := range entries {
		out.Items[i] = api.ActivityEntry{Id: e.ID, Action: e.Action, ActorName: e.ActorName, Changes: e.Changes, At: e.At}
	}
	return out, nil
}

func toAPI(n Note) api.Note {
	mentions := make([]api.NoteMention, len(n.Mentions))
	for i, m := range n.Mentions {
		mentions[i] = api.NoteMention{Id: m.UserID, Name: m.Name}
	}
	attendees := make([]api.NoteMention, len(n.Attendees))
	for i, m := range n.Attendees {
		attendees[i] = api.NoteMention{Id: m.UserID, Name: m.Name}
	}
	out := api.Note{
		Id: n.ID, SubjectType: api.NoteSubjectType(n.SubjectType), SubjectId: n.SubjectID, Kind: api.NoteKind(n.Kind),
		Body: n.Body, Sensitive: n.Sensitive, AuthorId: n.AuthorID, AuthorName: n.AuthorName, CreatedAt: n.CreatedAt, Mentions: mentions,
		Attendees: attendees, Version: int(n.Version), EditedAt: n.EditedAt,
	}
	if n.EditedBy != nil {
		out.EditedBy = &api.NoteMention{Id: n.EditedBy.UserID, Name: n.EditedBy.Name}
	}
	if n.Outcome != "" {
		o := api.CallOutcome(n.Outcome)
		out.Outcome = &o
	}
	if n.JobBrief {
		out.JobBrief = &n.JobBrief
	}
	if n.ImportedFrom != "" {
		from := api.NoteImportedFrom(n.ImportedFrom)
		out.ImportedFrom = &from
	}
	if n.Summary != nil {
		sum := summaryToAPI(*n.Summary)
		out.Summary = &sum
	}
	out.Replies = repliesToAPI(n.Replies)
	return out
}

// GetCallSummary handles GET /v1/call-summaries/{noteId}.
func (h *HTTP) GetCallSummary(ctx context.Context, req api.GetCallSummaryRequestObject) (api.GetCallSummaryResponseObject, error) {
	got, err := h.svc.GetSummary(ctx, authz.MustFromContext(ctx), req.NoteId)
	if err != nil {
		return nil, err
	}
	return api.GetCallSummary200JSONResponse(summaryToAPI(got)), nil
}

// SummarizeCall handles POST /v1/call-summaries/{noteId}.
func (h *HTTP) SummarizeCall(ctx context.Context, req api.SummarizeCallRequestObject) (api.SummarizeCallResponseObject, error) {
	got, err := h.svc.Summarize(ctx, authz.MustFromContext(ctx), req.NoteId)
	if err != nil {
		return nil, err
	}
	return api.SummarizeCall200JSONResponse(summaryToAPI(got)), nil
}

func summaryToAPI(s Summary) api.CallSummary {
	out := api.CallSummary{Status: api.CallSummaryStatus(s.Status), Sections: make([]api.CallSummarySection, len(s.Sections))}
	for i, sec := range s.Sections {
		out.Sections[i] = api.CallSummarySection{Heading: api.CallSummaryHeading(sec.Heading), Points: sec.Points}
	}
	if s.Error != "" {
		out.Error = &s.Error
	}
	return out
}

// UpdateNote handles PATCH /v1/notes/{noteId}.
func (h *HTTP) UpdateNote(ctx context.Context, req api.UpdateNoteRequestObject) (api.UpdateNoteResponseObject, error) {
	b := req.Body
	if b.Version < 0 || b.Version > math.MaxInt32 { // no note has such a version
		return nil, apperr.StaleVersion("note")
	}
	e := Edit{Version: int32(b.Version), Body: b.Body, Mentions: b.Mentions, JobBrief: b.JobBrief}
	if b.Attendees != nil {
		ids := *b.Attendees
		e.Attendees = &ids
	}
	if b.Reminders != nil {
		for _, day := range *b.Reminders {
			e.Reminders = append(e.Reminders, day.Time)
		}
	}
	if b.Outcome.IsSpecified() { // null takes it off
		o := ""
		if !b.Outcome.IsNull() {
			o = string(b.Outcome.MustGet())
		}
		e.Outcome = &o
	}
	n, err := h.svc.Update(ctx, authz.MustFromContext(ctx), req.NoteId, e)
	if err != nil {
		return nil, err
	}
	return api.UpdateNote200JSONResponse(withFile(toAPI(n), n)), nil
}

// SetNoteAttendees handles PUT /v1/notes/{noteId}/attendees.
func (h *HTTP) SetNoteAttendees(ctx context.Context, req api.SetNoteAttendeesRequestObject) (api.SetNoteAttendeesResponseObject, error) {
	n, err := h.svc.SetAttendees(ctx, authz.MustFromContext(ctx), req.NoteId, req.Body.Attendees)
	if err != nil {
		return nil, err
	}
	return api.SetNoteAttendees200JSONResponse(withFile(toAPI(n), n)), nil
}

// ListMentionable handles GET /v1/notes/mentionable.
func (h *HTTP) ListMentionable(ctx context.Context, req api.ListMentionableRequestObject) (api.ListMentionableResponseObject, error) {
	list, err := h.svc.Mentionable(ctx, authz.MustFromContext(ctx), string(req.Params.SubjectType), req.Params.SubjectId)
	if err != nil {
		return nil, err
	}
	out := api.ListMentionable200JSONResponse{Items: make([]api.Mentionable, len(list))}
	for i, m := range list {
		out.Items[i] = api.Mentionable{Id: m.ID, Name: m.Name, SeesSensitive: m.SeesSensitive}
	}
	return out, nil
}

// SuggestCallOutcome handles POST /v1/notes/outcome-suggestions.
func (h *HTTP) SuggestCallOutcome(ctx context.Context, req api.SuggestCallOutcomeRequestObject) (api.SuggestCallOutcomeResponseObject, error) {
	got, err := h.svc.Suggest(ctx, authz.MustFromContext(ctx), string(req.Body.Kind), req.Body.Text)
	if err != nil {
		return nil, err
	}
	return api.SuggestCallOutcome200JSONResponse(suggestionToAPI(got)), nil
}

// GetCallOutcomeSuggestion handles GET /v1/notes/outcome-suggestions/{suggestionId}.
func (h *HTTP) GetCallOutcomeSuggestion(ctx context.Context, req api.GetCallOutcomeSuggestionRequestObject) (api.GetCallOutcomeSuggestionResponseObject, error) {
	got, err := h.svc.GetSuggestion(ctx, authz.MustFromContext(ctx), req.SuggestionId)
	if err != nil {
		return nil, err
	}
	return api.GetCallOutcomeSuggestion200JSONResponse(suggestionToAPI(got)), nil
}

func suggestionToAPI(s Suggestion) api.CallOutcomeSuggestion {
	out := api.CallOutcomeSuggestion{Status: api.CallOutcomeSuggestionStatus(s.Status)}
	if s.ID != "" {
		out.Id = &s.ID
	}
	if s.Outcome != "" {
		o := api.CallOutcome(s.Outcome)
		out.Outcome = &o
	}
	return out
}
