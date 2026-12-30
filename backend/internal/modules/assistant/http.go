package assistant

import (
	"context"

	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP adapts the service to the generated API interface.
type HTTP struct{ svc *Service }

// GetAssistant handles GET /v1/assistant.
func (h *HTTP) GetAssistant(ctx context.Context, _ api.GetAssistantRequestObject) (api.GetAssistantResponseObject, error) {
	st, err := h.svc.Status(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.GetAssistant200JSONResponse{Enabled: st.Enabled, UsedTokens: st.UsedTokens, MonthlyTokens: st.LimitTokens, UsedPercent: st.UsedPercent}, nil
}

// ListAssistantAnswers handles GET /v1/assistant/answers.
func (h *HTTP) ListAssistantAnswers(ctx context.Context, req api.ListAssistantAnswersRequestObject) (api.ListAssistantAnswersResponseObject, error) {
	rows, names, feedback, err := h.svc.List(ctx, authz.MustFromContext(ctx), string(req.Params.SubjectType), req.Params.SubjectId)
	if err != nil {
		return nil, err
	}
	out := api.AssistantAnswerList{Items: make([]api.AssistantAnswer, len(rows))}
	for i, r := range rows {
		out.Items[i] = answerToAPI(r, names)
		if f, ok := feedback[r.ID]; ok {
			fb := feedbackToAPI(f)
			out.Items[i].Feedback = &fb
		}
	}
	return api.ListAssistantAnswers200JSONResponse(out), nil
}

// GetCatchUp handles GET /v1/assistant/catch-up.
func (h *HTTP) GetCatchUp(ctx context.Context, req api.GetCatchUpRequestObject) (api.GetCatchUpResponseObject, error) {
	c, err := h.svc.CatchUp(ctx, authz.MustFromContext(ctx), string(req.Params.SubjectType), req.Params.SubjectId)
	if err != nil {
		return nil, err
	}
	return api.GetCatchUp200JSONResponse(catchUpToAPI(c)), nil
}

// AskAssistant handles POST /v1/assistant/answers.
func (h *HTTP) AskAssistant(ctx context.Context, req api.AskAssistantRequestObject) (api.AskAssistantResponseObject, error) {
	b := req.Body
	q := Question{SubjectType: string(b.SubjectType), SubjectID: b.SubjectId, Kind: string(b.Kind), Question: b.Question, OnPage: deref(b.CandidateId), Document: deref(b.DocumentId), Editing: deref(b.EditingCvId)}
	q.Dropped = b.Dropped != nil && *b.Dropped
	if b.OnScreen != nil {
		q.Screen = &Screen{Type: string(b.OnScreen.Type), ID: b.OnScreen.Id}
	}
	if b.Page != nil {
		q.Page = &Page{URL: b.Page.Url, Text: b.Page.Text, Title: deref(b.Page.Title), Person: deref(b.Page.Person)}
	}
	if b.WhatsNew != nil {
		for _, e := range *b.WhatsNew {
			q.WhatsNew = append(q.WhatsNew, WhatsNewEntry{Version: e.Version, Lines: e.Lines})
		}
	}
	q.HowTo = howToFrom(b.HowTo)
	a, names, err := h.svc.Ask(ctx, authz.MustFromContext(ctx), q)
	if err != nil {
		return nil, err
	}
	return api.AskAssistant202JSONResponse(answerToAPI(a, names)), nil
}

// DraftEmailWithAi handles POST /v1/assistant/email-drafts.
func (h *HTTP) DraftEmailWithAi(ctx context.Context, req api.DraftEmailWithAiRequestObject) (api.DraftEmailWithAiResponseObject, error) {
	b := req.Body
	ask := EmailAsk{Mode: string(b.Mode), Recipient: string(b.Recipient), Instruction: b.Instruction, Subject: b.Subject,
		Draft: b.Draft, TheirText: b.TheirMessage, ApplicationID: b.ApplicationId, Signed: b.Signed != nil && *b.Signed}
	if b.Style != nil {
		st := string(*b.Style)
		ask.Style = &st
	}
	d, err := h.svc.DraftEmail(ctx, authz.MustFromContext(ctx), ask)
	if err != nil {
		return nil, err
	}
	return api.DraftEmailWithAi202JSONResponse(emailToAPI(d)), nil
}

// GetAiEmailDraft handles GET /v1/assistant/email-drafts/{draftId}.
func (h *HTTP) GetAiEmailDraft(ctx context.Context, req api.GetAiEmailDraftRequestObject) (api.GetAiEmailDraftResponseObject, error) {
	d, err := h.svc.EmailDraft(ctx, authz.MustFromContext(ctx), req.DraftId)
	if err != nil {
		return nil, err
	}
	return api.GetAiEmailDraft200JSONResponse(emailToAPI(d)), nil
}

func emailToAPI(r store.AssistantEmail) api.AssistantEmailDraft {
	return api.AssistantEmailDraft{Id: r.ID, Status: api.AssistantEmailStatus(r.Status), Subject: apiconv.OrNull(r.Subject),
		Body: apiconv.OrNull(r.Body), Error: apiconv.OrNull(r.Error), CreatedAt: r.CreatedAt}
}

func answerToAPI(r store.AssistantAnswer, names map[string]string) api.AssistantAnswer {
	return api.AssistantAnswer{
		Id: r.ID, SubjectType: api.AssistantSubjectType(r.SubjectType), SubjectId: r.SubjectID, Kind: api.AssistantKind(r.Kind),
		Question: apiconv.OrNull(r.Question), Status: api.AssistantAnswerStatus(r.Status), Answer: apiconv.OrNull(r.Answer),
		Error: apiconv.OrNull(r.Error), Model: apiconv.OrNull(r.Model), Read: apiconv.OrNull(r.Read), People: peopleToAPI(r.People, names), Actions: actionsToAPI(r.Actions), Dropped: droppedToAPI(r.Dropped), CreatedAt: r.CreatedAt, AnsweredAt: apiconv.OrNull(r.AnsweredAt),
	}
}

// droppedToAPI is the record dropped on Bola for an answer (its "Dropped:"
// chip after a reload), its kind from its id; nil for none.
func droppedToAPI(id *string) *api.AssistantDropped {
	if id == nil {
		return nil
	}
	if k := idKind(*id); k != "" {
		return &api.AssistantDropped{Kind: api.AssistantDroppedKind(k), Id: *id}
	}
	return nil
}

func catchUpToAPI(c Plain) api.AssistantCatchUp {
	out := api.AssistantCatchUp{
		Since: c.Since, ReadText: c.ReadText,
		Read: api.AssistantCatchUpRead{Notes: c.Read.Notes, Calls: c.Read.Calls, Replies: c.Read.Replies, Interviews: c.Read.Interviews,
			StageMoves: c.Read.StageMoves, ClientComments: c.Read.ClientComments, Tasks: c.Read.Tasks},
		Moves: []api.AssistantCatchUpMove{}, ClientAnswers: []api.AssistantCatchUpClientAnswer{}, Tasks: []api.AssistantCatchUpTask{},
		LastContact: nullable.NewNullNullable[api.AssistantCatchUpContact](), NextInterview: nullable.NewNullNullable[api.AssistantCatchUpInterview](),
	}
	for _, m := range c.Moves {
		mv := api.AssistantCatchUpMove{CandidateName: m.CandidateName, JobTitle: m.JobTitle, CompanyName: m.CompanyName,
			ToStage: api.Stage(m.To), At: m.At, FromStage: nullable.NewNullNullable[api.Stage]()}
		if m.From != nil {
			mv.FromStage = nullable.NewNullableWithValue(api.Stage(*m.From))
		}
		out.Moves = append(out.Moves, mv)
	}
	if n := c.LastContact; n != nil {
		last := api.AssistantCatchUpContact{Kind: api.NoteKind(n.Kind), At: n.At}
		if n.Outcome != "" {
			o := api.CallOutcome(n.Outcome)
			last.Outcome = &o
		}
		out.LastContact = nullable.NewNullableWithValue(last)
	}
	if iv := c.NextInterview; iv != nil {
		out.NextInterview = nullable.NewNullableWithValue(api.AssistantCatchUpInterview{Title: iv.Title, StartsAt: iv.StartsAt,
			CandidateName: iv.CandidateName, JobTitle: iv.JobTitle, CompanyName: iv.CompanyName})
	}
	for _, a := range c.ClientAnswers {
		out.ClientAnswers = append(out.ClientAnswers, api.AssistantCatchUpClientAnswer{Decision: api.AssistantCatchUpClientAnswerDecision(a.Decision), At: a.At,
			CandidateName: a.CandidateName, JobTitle: a.JobTitle, CompanyName: a.CompanyName})
	}
	for _, t := range c.Tasks {
		out.Tasks = append(out.Tasks, api.AssistantCatchUpTask{Title: t.Title, DueOn: openapi_types.Date{Time: t.DueOn}, Overdue: t.Overdue})
	}
	return out
}
