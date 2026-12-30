package notes

import (
	"context"
	"math"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// CreateNoteReply handles POST /v1/notes/{noteId}/replies.
func (h *HTTP) CreateNoteReply(ctx context.Context, req api.CreateNoteReplyRequestObject) (api.CreateNoteReplyResponseObject, error) {
	var tagged []string
	if req.Body.Mentions != nil {
		tagged = *req.Body.Mentions
	}
	r, err := h.svc.Reply(ctx, authz.MustFromContext(ctx), req.NoteId, req.Body.Body, tagged)
	if err != nil {
		return nil, err
	}
	return api.CreateNoteReply201JSONResponse(replyToAPI(r)), nil
}

// UpdateNoteReply handles PATCH /v1/notes/{noteId}/replies/{replyId}.
func (h *HTTP) UpdateNoteReply(ctx context.Context, req api.UpdateNoteReplyRequestObject) (api.UpdateNoteReplyResponseObject, error) {
	b := req.Body
	if b.Version < 0 || b.Version > math.MaxInt32 { // no reply has such a version
		return nil, apperr.StaleVersion("reply")
	}
	r, err := h.svc.EditReply(ctx, authz.MustFromContext(ctx), req.NoteId, req.ReplyId, ReplyEdit{Version: int32(b.Version), Body: b.Body, Mentions: b.Mentions})
	if err != nil {
		return nil, err
	}
	return api.UpdateNoteReply200JSONResponse(replyToAPI(r)), nil
}

// DeleteNoteReply handles DELETE /v1/notes/{noteId}/replies/{replyId}.
func (h *HTTP) DeleteNoteReply(ctx context.Context, req api.DeleteNoteReplyRequestObject) (api.DeleteNoteReplyResponseObject, error) {
	if err := h.svc.DeleteReply(ctx, authz.MustFromContext(ctx), req.NoteId, req.ReplyId); err != nil {
		return nil, err
	}
	return api.DeleteNoteReply204Response{}, nil
}

func replyToAPI(r Reply) api.NoteReply {
	out := api.NoteReply{Id: r.ID, Body: r.Body, AuthorId: r.AuthorID, AuthorName: r.AuthorName, CreatedAt: r.CreatedAt,
		Mentions: make([]api.NoteMention, len(r.Mentions)), Version: int(r.Version), EditedAt: r.EditedAt}
	for i, m := range r.Mentions {
		out.Mentions[i] = api.NoteMention{Id: m.UserID, Name: m.Name}
	}
	if r.EditedBy != nil {
		out.EditedBy = &api.NoteMention{Id: r.EditedBy.UserID, Name: r.EditedBy.Name}
	}
	return out
}

// repliesToAPI is a note's replies as it carries them; nil when it has none.
func repliesToAPI(replies []Reply) *[]api.NoteReply {
	if len(replies) == 0 {
		return nil
	}
	out := make([]api.NoteReply, len(replies))
	for i, r := range replies {
		out[i] = replyToAPI(r)
	}
	return &out
}
