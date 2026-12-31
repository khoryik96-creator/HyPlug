package jobs

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// ListJobBriefs handles GET /v1/jobs/{jobId}/briefs.
func (h *HTTP) ListJobBriefs(ctx context.Context, req api.ListJobBriefsRequestObject) (api.ListJobBriefsResponseObject, error) {
	calls, err := h.svc.JobBriefs(ctx, authz.MustFromContext(ctx), req.JobId)
	if err != nil {
		return nil, err
	}
	out := api.JobBriefList{Items: make([]api.JobBriefCall, len(calls))}
	for i, c := range calls {
		out.Items[i] = api.JobBriefCall{
			NoteId: c.NoteID, Kind: api.NoteKind(c.Kind), Body: c.Body, Sensitive: c.Sensitive, AuthorName: c.AuthorName,
			CreatedAt: c.CreatedAt, EditedAt: c.EditedAt, Mentions: peopleToAPI(c.Mentions), Attendees: peopleToAPI(c.Attendees),
			Contact: api.JobBriefContact{Id: c.ContactID, Name: c.ContactName, Title: c.ContactTitle}, Used: c.Used,
		}
	}
	return api.ListJobBriefs200JSONResponse(out), nil
}

func peopleToAPI(people []BriefPerson) []api.NoteMention {
	out := make([]api.NoteMention, len(people))
	for i, p := range people {
		out[i] = api.NoteMention{Id: p.ID, Name: p.Name}
	}
	return out
}

// UseJobBrief handles PUT /v1/jobs/{jobId}/briefs/{noteId}.
func (h *HTTP) UseJobBrief(ctx context.Context, req api.UseJobBriefRequestObject) (api.UseJobBriefResponseObject, error) {
	if err := h.svc.UseJobBrief(ctx, authz.MustFromContext(ctx), req.JobId, req.NoteId); err != nil {
		return nil, err
	}
	return api.UseJobBrief204Response{}, nil
}

// DropJobBrief handles DELETE /v1/jobs/{jobId}/briefs/{noteId}.
func (h *HTTP) DropJobBrief(ctx context.Context, req api.DropJobBriefRequestObject) (api.DropJobBriefResponseObject, error) {
	if err := h.svc.DropJobBrief(ctx, authz.MustFromContext(ctx), req.JobId, req.NoteId); err != nil {
		return nil, err
	}
	return api.DropJobBrief204Response{}, nil
}
