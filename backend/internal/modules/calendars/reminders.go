package calendars

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// PlaceReminder puts the placeholder of a reminder Bola set on p's calendar,
// in the caller's transaction (1.253.11). It is made once for offer: asked
// again while it is there, it makes no second one (made is false). noteID is
// the note that reminds of it ("": none), which it leaves the calendar with
// (NotesDeleted); the caller makes sure that note is there and stays until
// the transaction ends.
func (m *Module) PlaceReminder(ctx context.Context, tx pgx.Tx, p authz.Principal, offer, noteID string, event api.CalendarEventInput) (made bool, err error) {
	if _, err := personal(ctx); err != nil {
		return false, err
	}
	in, err := normalize(inputOf(event))
	if err != nil {
		return false, err
	}
	in.OfferKey = &offer
	if noteID != "" {
		in.NoteID = &noteID
	}
	q := store.New(tx)
	if err := q.ReleaseReminderOffer(ctx, &offer); err != nil {
		return false, err
	}
	if there, err := q.ReminderOfferPlaced(ctx, &offer); err != nil || there {
		return false, err
	}
	_, err = m.service.saveIn(ctx, tx, p, "", 0, in)
	return err == nil, err
}

// NotesDeleted is told, in the deleting transaction and after the notes are
// gone, of notes deleted (one by its writer, or a candidate's with them for
// good): the placeholders of the reminders they held leave the calendars of
// whoever set them, in Outlook too, and keep nothing about anyone. An Outlook
// disconnected by then has its copy deleted if it is connected again.
func (m *Module) NotesDeleted(ctx context.Context, tx pgx.Tx, ids ...string) error {
	if len(ids) == 0 {
		return nil
	}
	tenant, err := store.New(tx).CurrentCalendarTenant(ctx)
	if err != nil {
		return err
	}
	var rows []store.CalendarEvent
	err = database.AsSystem(ctx, tx, tenant, func() error { // anyone's calendar, whoever deletes the note
		q := store.New(tx)
		if rows, err = q.ForgetNoteReminders(ctx, ids); err != nil {
			return err
		}
		for _, row := range rows {
			if err := managedBusy(ctx, tx, row); err != nil {
				return err
			}
			conn, err := q.CalendarConnection(ctx, row.UserID)
			if database.IsNoRows(err) {
				continue // not connected, or no longer
			}
			if err != nil {
				return err
			}
			if err := m.service.queuePush(ctx, tx, tenant, row.ID, conn.ID); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	for _, row := range rows {
		if err := audit.Record(ctx, tx, audit.Entry{Action: "calendar.changed", EntityType: "calendar_event", EntityID: row.ID,
			Changes: map[string]any{"cancelled": true, "reason": "note deleted"}}); err != nil {
			return err
		}
	}
	return nil
}
