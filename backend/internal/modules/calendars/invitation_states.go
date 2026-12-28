package calendars

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// organizerSends is what others than its organizer read of an invitation that
// did not reach Outlook: the reason is about the organizer's own calendar.
const organizerSends = "It is not in Outlook as it is here. Only the person who sent it can send it again."

// InvitationStates are where the Outlook invitations of these interviews
// stand, by interview. One without an invitation is "none" for a person who
// could send it from their calendar, and left out for others.
func (m *Module) InvitationStates(ctx context.Context, tx pgx.Tx, p authz.Principal, ids []string) (map[string]api.InterviewInvitationState, error) {
	out := make(map[string]api.InterviewInvitationState, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	q := store.New(tx)
	var conn store.CalendarConnection
	if p.Can(api.PermissionInterviewsSchedule) && p.Can(api.PermissionCalendarsUse) {
		var err error
		if conn, err = q.CalendarConnection(ctx, p.UserID); err != nil && !database.IsNoRows(err) {
			return nil, err
		}
	}
	sends := conn.ID != "" && conn.Status != "reconnect"
	if sends {
		for _, id := range ids {
			out[id] = api.InterviewInvitationState{Status: api.InterviewInvitationStatusNone, CanSend: true, Issue: c.OrNull[string](nil)}
		}
	}
	err := database.AsSystem(ctx, tx, p.TenantID, func() error {
		rows, err := q.InterviewInvitations(ctx, ids)
		for _, row := range rows {
			state := invitationFor(row, p.UserID)
			out[text(row.SourceID)] = api.InterviewInvitationState{Status: state.Status, Issue: state.Issue,
				CanSend: sends && notInOutlook(row) && row.UserID == p.UserID && inviteCalendar(row, conn) &&
					(row.Status == "active" && row.StartsAt.After(m.service.now()) || row.Status != "active" && row.RemoteID != nil)}
		}
		return err
	})
	return out, err
}

// invitationFor is an invitation as this person may read it.
func invitationFor(row store.CalendarEvent, user string) api.InterviewInvitation {
	out := invitationAPI(row)
	if row.ID != "" && row.UserID != user && notInOutlook(row) {
		out.Issue = c.OrNull(ptr(organizerSends))
	}
	return out
}
