package calendars

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// attendees lists the people on the person's own appointments (never anyone
// else's), most invited first, as Outlook suggests them for a new invite.
func (s *Service) attendees(ctx context.Context, p authz.Principal, typed string) (api.CalendarPeople, error) {
	out := api.CalendarPeople{Items: []api.CalendarPerson{}}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		own := ""
		conn, err := q.CalendarConnection(ctx, p.UserID)
		if err == nil {
			own = conn.Address
		} else if !database.IsNoRows(err) {
			return err
		}
		rows, err := q.AttendeeSuggestions(ctx, store.AttendeeSuggestionsParams{Own: own, Typed: strings.TrimSpace(typed)})
		if err != nil {
			return err
		}
		for _, row := range rows {
			var name *string
			if row.Name != "" {
				name = &row.Name
			}
			out.Items = append(out.Items, api.CalendarPerson{Email: row.Email, Name: apiconv.OrNull(name)})
		}
		return nil
	})
	return out, err
}

func (h *HTTP) SuggestCalendarAttendees(ctx context.Context, r api.SuggestCalendarAttendeesRequestObject) (api.SuggestCalendarAttendeesResponseObject, error) {
	p, err := personal(ctx)
	if err != nil {
		return nil, err
	}
	typed := ""
	if r.Params.Q != nil {
		typed = *r.Params.Q
	}
	v, err := h.svc.attendees(ctx, p, typed)
	return api.SuggestCalendarAttendees200JSONResponse(v), err
}
