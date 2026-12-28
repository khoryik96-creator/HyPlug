package calendars

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// applySnapshot makes HyPlug's copy of the calendar and its busy times those of
// events. One whose time cannot be known is left out and logged: what HyPlug had
// of it stays, at the time it had, as it is still in Outlook. No one event ever
// stops the others.
func (s *Service) applySnapshot(ctx context.Context, tx pgx.Tx, c store.CalendarConnection, events []graphEvent, missing map[string]bool, from, to time.Time) error {
	q := store.New(tx)
	old, err := q.RemoteEventsInWindow(ctx, store.RemoteEventsInWindowParams{UserID: c.UserID, ConnectionID: ptr(c.ID), FromTime: from, ToTime: to})
	if err != nil {
		return err
	}
	if err := q.ClearOutlookBusy(ctx, c.UserID); err != nil {
		return err
	}
	busy := store.InsertOutlookBusyParams{UserID: c.UserID}
	seen := map[string]bool{}
	var ours map[string]store.CalendarEvent // loaded only when an unknown event carries a transaction ID
	leftOut, why := 0, error(nil)
	for _, e := range events {
		seen[e.ID] = true
		row, err := q.RemoteCalendarEvent(ctx, store.RemoteCalendarEventParams{UserID: c.UserID, ConnectionID: ptr(c.ID), RemoteID: ptr(e.ID)})
		unknown := database.IsNoRows(err)
		if err != nil && !unknown {
			return err
		}
		if e.TransactionID != "" && (unknown || row.Source == "outlook") && ours == nil {
			if ours, err = s.byTransaction(ctx, q, c); err != nil {
				return err
			}
		}
		if mine, ok := ours[e.TransactionID]; ok && !e.IsCancelled && e.TransactionID != "" && (unknown || row.Source == "outlook") {
			// Our create reached Outlook but its answer was lost: the event is
			// this row's. Take it back from the import and push the row as it
			// is now (a change, or the delete of a cancelled appointment).
			if row, err = s.adopt(ctx, tx, c, mine, e); err != nil {
				return err
			}
			unknown = false
		}
		start, end, noTime := e.times()
		if noTime != nil {
			leftOut, why = leftOut+1, noTime
			start, end = row.StartsAt, row.EndsAt // none when it is unknown
		}
		source, sourceID := "outlook", e.ID
		if !unknown && row.Source != "outlook" {
			source, sourceID = row.Source, row.ID
			if row.SourceID != nil {
				sourceID = *row.SourceID
			}
			if noTime == nil {
				if err := s.mergeRemote(ctx, tx, c, row, e); err != nil {
					return err
				}
				if err := s.checkInvite(ctx, tx, c, row.ID, e); err != nil {
					return err
				}
			}
			if row.Source == "local" && noTime == nil {
				// Outlook has this appointment: its busy time (or Free) governs
				// from now on, not the interval kept while it was on its way.
				if err := q.ClearManagedBusy(ctx, store.ClearManagedBusyParams{UserID: row.UserID, Source: "local", SourceID: row.ID}); err != nil {
					return err
				}
			}
		} else if !e.IsCancelled && noTime == nil {
			people := e.attendees()
			attendees, _ := json.Marshal(people[:min(len(people), maxEventAttendees)])
			title := bounded(e.Subject, 200)
			if title == "" {
				title = "Busy"
			}
			if err := q.ImportOutlookEvent(ctx, store.ImportOutlookEventParams{UserID: c.UserID, Title: title, Notes: bounded(e.BodyPreview, 4000), Location: bounded(e.Location.DisplayName, 500), StartsAt: start, EndsAt: end, AllDay: e.IsAllDay, Attendees: attendees, SourceID: ptr(c.ID + ":" + e.ID), RemoteID: ptr(e.ID), ConnectionID: ptr(c.ID), RemoteKey: e.key(), WebUrl: safeWebURL(e.WebLink), JoinUrl: e.join()}); err != nil {
				return err
			}
		} else if e.IsCancelled && !unknown {
			if err := q.RemoveImportedCalendarEvent(ctx, row.ID); err != nil {
				return err
			}
		}
		// A HyPlug appointment cancelled here (a panel member taken off, say)
		// no longer counts while its Outlook copy waits to be deleted.
		if e.takesTime(start, end) && start.Before(to) && end.After(from) && (unknown || row.Status == "active") {
			busy.Starts = append(busy.Starts, start)
			busy.Ends = append(busy.Ends, end)
			busy.Sources = append(busy.Sources, source)
			busy.SourceIds = append(busy.SourceIds, sourceID)
		}
	}
	if leftOut > 0 {
		logx.From(ctx).Info("outlook calendar: appointments left out", "count", leftOut, "error", why)
	}
	for _, row := range old {
		if row.RemoteID == nil || seen[*row.RemoteID] {
			continue
		}
		if row.Source == "outlook" {
			if err := q.RemoveImportedCalendarEvent(ctx, row.ID); err != nil {
				return err
			}
		} else if missing[row.ID] {
			if row.Source == "local" {
				if err := q.CancelManagedFromOutlook(ctx, row.ID); err != nil {
					return err
				}
				updated, err := q.CalendarEvent(ctx, row.ID)
				if err != nil {
					return err
				}
				if err := managedBusy(ctx, tx, updated); err != nil {
					return err
				}
			} else {
				if err := q.MarkCalendarConflict(ctx, store.MarkCalendarConflictParams{ID: row.ID, RemoteSnapshot: goneSnapshot, SyncError: ptr(goneInOutlook)}); err != nil {
					return err
				}
			}
		}
	}
	if len(busy.Starts) > 0 {
		return q.InsertOutlookBusy(ctx, busy)
	}
	return nil
}

// byTransaction maps the transaction IDs this connection's creates carried
// (the current and previous generation) to rows not tied to an event yet.
func (s *Service) byTransaction(ctx context.Context, q *store.Queries, c store.CalendarConnection) (map[string]store.CalendarEvent, error) {
	rows, err := q.UnreceiptedCalendarEvents(ctx, store.UnreceiptedCalendarEventsParams{UserID: c.UserID, ConnectionID: c.ID})
	out := make(map[string]store.CalendarEvent, 2*len(rows))
	for _, r := range rows {
		if r.Source == invitationSource && !inviteCalendar(r, c) {
			continue
		}
		out[transactionID(r, r.RemoteGeneration)] = r
		if r.RemoteGeneration > 0 {
			out[transactionID(r, r.RemoteGeneration-1)] = r
		}
	}
	return out, err
}

func (s *Service) adopt(ctx context.Context, tx pgx.Tx, c store.CalendarConnection, row store.CalendarEvent, e graphEvent) (store.CalendarEvent, error) {
	q := store.New(tx)
	if err := q.ReleaseImportedRemote(ctx, store.ReleaseImportedRemoteParams{UserID: c.UserID, ConnectionID: ptr(c.ID), RemoteID: ptr(e.ID)}); err != nil {
		return row, err
	}
	if err := q.AdoptCalendarRemote(ctx, store.AdoptCalendarRemoteParams{ID: row.ID, RemoteID: ptr(e.ID), RemoteKey: e.key(), ConnectionID: ptr(c.ID)}); err != nil {
		return row, err
	}
	if err := s.queuePush(ctx, tx, c.TenantID, row.ID, c.ID); err != nil {
		return row, err
	}
	return q.CalendarEvent(ctx, row.ID)
}

func (s *Service) mergeRemote(ctx context.Context, tx pgx.Tx, c store.CalendarConnection, row store.CalendarEvent, e graphEvent) error {
	q := store.New(tx)
	missingAttendee, err := saveCandidateResponse(ctx, q, row, e)
	if err != nil {
		return err
	}
	if row.Source == invitationSource && row.Teams && row.JoinUrl == nil && !e.IsCancelled {
		if link := e.join(); link != nil {
			if err := q.SaveInterviewJoinLink(ctx, store.SaveInterviewJoinLinkParams{ID: row.ID, JoinUrl: link, ExpectedVersion: row.Version}); err != nil {
				return err
			}
		}
	}
	changedInvitation := row.Source == invitationSource && (missingAttendee || e.IsCancelled)
	sameRemote := text(row.RemoteKey) == text(e.key())
	if (sameRemote && (!changedInvitation || row.SyncStatus == "conflict")) || row.Version != row.SentVersion {
		return nil // nothing new in Outlook (or its change is already marked), or ours is on its way
	}
	if row.Source != "local" {
		return s.mergeManaged(ctx, tx, c.TenantID, row, e, missingAttendee)
	}
	return s.mergeLocal(ctx, tx, row, e)
}

// mergeLocal takes into an own appointment what was changed in Outlook.
func (s *Service) mergeLocal(ctx context.Context, tx pgx.Tx, row store.CalendarEvent, e graphEvent) error {
	q := store.New(tx)
	start, end, err := e.timesIn(row.TimeZone)
	if err != nil {
		return err
	}
	// Outlook answers with the body as text. Only a text changed in Outlook since
	// the last receipt replaces the notes (and their formatting): a reply or
	// another change leaves HyPlug's formatted notes as they are, and so do the
	// join details Outlook writes under a Teams meeting's text.
	there := outlookText(e)
	bodyChanged := !sameText(there, ownText(row))
	known := knownEvent(row)
	if known != nil {
		bodyChanged = !sameText(there, outlookText(*known))
	}
	bodyChanged = bodyChanged && e.Body.ContentType == "text"
	next := store.UpdateManagedFromOutlookParams{ID: row.ID, Title: bounded(e.Subject, 200), Notes: row.Notes, PlainBody: bodyChanged, Location: row.Location, StartsAt: start, EndsAt: end, AllDay: e.IsAllDay, Free: row.Free,
		// The Teams meeting turned off in Outlook: a later change must not ask for a new one.
		TeamsOff:  row.Teams && known != nil && known.OnlineMeeting != nil && e.OnlineMeeting == nil,
		Status:    "active",
		RemoteKey: e.key(), WebUrl: safeWebURL(e.WebLink), JoinUrl: e.join(), RemoteSnapshot: snapshotOf(row, e)}
	if bodyChanged {
		next.Notes = bounded(there, 4000)
	}
	if next.Title == "" {
		next.Title = "Busy"
	}
	if !samePlace(row, e) {
		next.Location = bounded(e.Location.DisplayName, 500)
	}
	if e.IsCancelled {
		next.Status = "cancelled"
	}
	if e.ShowAs != "" { // Free or busy as Outlook shows it now: a person may have changed it there
		next.Free = e.ShowAs == showFree
	}
	people := e.attendees()
	next.Attendees, _ = json.Marshal(people)
	if row.SyncStatus == "synced" && next.Title == row.Title && !bodyChanged && next.Location == row.Location && next.StartsAt.Equal(row.StartsAt) && next.EndsAt.Equal(row.EndsAt) &&
		next.AllDay == row.AllDay && next.Free == row.Free && !next.TeamsOff && next.Status == row.Status && sameAttendees(people, row.Attendees) {
		return q.AcceptLocalReceipt(ctx, store.AcceptLocalReceiptParams{ID: row.ID, RemoteKey: next.RemoteKey, RemoteSnapshot: next.RemoteSnapshot, WebUrl: next.WebUrl, JoinUrl: next.JoinUrl})
	}
	if err := q.UpdateManagedFromOutlook(ctx, next); err != nil {
		return err
	}
	updated, err := q.CalendarEvent(ctx, row.ID)
	if err != nil {
		return err
	}
	return managedBusy(ctx, tx, updated)
}
