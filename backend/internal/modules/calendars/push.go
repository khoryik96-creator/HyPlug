package calendars

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

func (s *Service) push(ctx context.Context, job jobqueue.Job) error {
	var payload api.CalendarPushJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	initial, err := s.connectionByID(ctx, job.TenantID, payload.ConnectionId)
	if database.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return err
	}
	return s.network(ctx, job.TenantID, initial.UserID, true, func(ctx context.Context, conn *pgx.Conn) error {
		p := authz.System(job.TenantID)
		var current store.CalendarConnection
		var row store.CalendarEvent
		err := database.InTx(ctx, conn, p, func(t pgx.Tx) error {
			var err error
			current, err = store.New(t).CalendarConnectionByID(ctx, payload.ConnectionId)
			if err != nil {
				return err
			}
			row, err = store.New(t).CalendarEvent(ctx, payload.EventId)
			return err
		})
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if row.UserID != current.UserID || row.Source == "outlook" || row.SyncStatus == "synced" || row.SyncStatus == "local" || row.SyncStatus == "conflict" || row.SyncStatus == "failed" {
			return nil
		}
		if row.Source == invitationSource {
			args := store.TryLockInterviewInvitationParams{TenantID: p.TenantID, SourceID: text(row.SourceID)}
			locked, err := store.New(conn).TryLockInterviewInvitation(ctx, args)
			if err != nil {
				return err
			}
			if !locked {
				return jobqueue.Later(s.now().Add(5 * time.Second))
			}
			// Held while the invitation is checked against its interview, never
			// across Outlook's answer: an edit to the interview must not wait on
			// Microsoft. An edit made meanwhile leaves the row pending (its version
			// moves on past the one sent), so the receipt queues another push.
			released := false
			unlock := func() {
				if !released {
					released = true
					releaseInvitationLock(conn, args)
				}
			}
			defer unlock()
			var organizer authz.Principal
			var active bool
			err = database.InTx(ctx, conn, p, func(tx pgx.Tx) error {
				var err error
				row, err = store.New(tx).CalendarEvent(ctx, payload.EventId)
				if err != nil || row.SyncStatus != "pending" {
					return err
				}
				organizer, active, err = s.deps.Users.PrincipalFor(ctx, tx, row.UserID)
				return err
			})
			if database.IsNoRows(err) {
				return nil
			}
			if err != nil || row.SyncStatus != "pending" {
				return err
			}
			if !active || !organizer.Can(api.PermissionInterviewsSchedule) || !organizer.Can(api.PermissionCalendarsUse) {
				return s.pushFailure(ctx, conn, p, row, current, &stoppedPush{"The person who arranged this interview may no longer send interview invitations."})
			}
			err = database.InTx(ctx, conn, organizer, func(tx pgx.Tx) error {
				return s.validateInvitationPush(ctx, tx, row, current)
			})
			if problem, ok := apperr.As(err); ok {
				return s.pushFailure(ctx, conn, p, row, current, &stoppedPush{problem.Message})
			}
			if err != nil {
				return err
			}
			unlock()
		}
		token, err := s.access(ctx, conn, current)
		if err != nil {
			return s.pushFailure(ctx, conn, p, row, current, err)
		}
		same := row.RemoteID != nil && (text(row.RemoteConnection) == current.ID || row.Source == invitationSource && inviteCalendar(row, current))
		if row.Status == "cancelled" {
			if same {
				if err := s.cancelRemote(ctx, current, row, token); err != nil {
					return s.pushFailure(ctx, conn, p, row, current, err)
				}
			}
			return s.receipt(ctx, conn, p, row, current, outcome{})
		}
		if same {
			return s.sendChange(ctx, conn, p, row, current, token)
		}
		body, err := eventBody(row)
		if err != nil {
			return err
		}
		made, err := s.writeEvent(ctx, http.MethodPost, current, row, token, json.RawMessage(body), "")
		if err != nil {
			return s.pushFailure(ctx, conn, p, row, current, err)
		}
		return s.receipt(ctx, conn, p, row, current, s.checked(ctx, current, token, row, outcome{event: made, sent: outlookDiff{Title: true, Location: true, Body: true, Attendees: true, Time: true}}))
	})
}

// receipt keeps what Outlook confirmed. Changes made there that this write
// left as they are are taken in, as at a refresh.
func (s *Service) receipt(ctx context.Context, conn *pgx.Conn, p authz.Principal, row store.CalendarEvent, c store.CalendarConnection, o outcome) error {
	remote := o.event
	var remoteID *string
	if remote.ID != "" {
		remoteID = &remote.ID
	}
	kept, key, version := remote, remote.key(), row.Version
	if o.unseen != nil {
		kept, key = *o.unseen, row.RemoteKey
	}
	snapshot := snapshotOf(row, kept)
	if o.sent.Body {
		kept.TextSent = o.remark != textLost
		snapshot, _ = json.Marshal(kept)
	}
	if o.lost != "" {
		version-- // not sent: no refresh takes Outlook's half of it over HyPlug's
	}
	// The receipt commits independently of the queue transaction. A retry reuses
	// both this ID and the stable Graph transactionId if the worker loses its lease.
	return database.InTx(ctx, conn, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if remoteID != nil { // a sync may have imported this event before its receipt: it is ours
			if err := q.ReleaseImportedRemote(ctx, store.ReleaseImportedRemoteParams{UserID: row.UserID, ConnectionID: ptr(c.ID), RemoteID: remoteID}); err != nil {
				return err
			}
			if err := q.ReleaseImportedBusy(ctx, store.ReleaseImportedBusyParams{UserID: row.UserID, RemoteID: *remoteID}); err != nil {
				return err
			}
		}
		updated, err := q.SaveCalendarReceipt(ctx, store.SaveCalendarReceiptParams{ID: row.ID, ConnectionID: ptr(c.ID), SentVersion: version, RemoteID: remoteID, RemoteKey: key, RemoteSnapshot: snapshot, WebUrl: safeWebURL(remote.WebLink), JoinUrl: remote.join()})
		if err != nil || updated == 0 {
			return err
		}
		if o.lost != "" {
			return q.CalendarPushFailed(ctx, store.CalendarPushFailedParams{ID: row.ID, ExpectedVersion: row.Version, SyncError: &o.lost})
		}
		if o.remark != "" {
			if err := q.RemarkCalendarEvent(ctx, store.RemarkCalendarEventParams{ID: row.ID, ExpectedVersion: row.Version, SyncError: &o.remark, SendText: o.remark == textLost}); err != nil {
				return err
			}
		}
		if row.Source == invitationSource {
			if done, err := s.invitationReceipt(ctx, tx, p.TenantID, row, remote, remoteID != nil); err != nil || done {
				return err
			}
		}
		if o.unseen == nil {
			return nil
		}
		fresh, err := q.CalendarEvent(ctx, row.ID)
		if err != nil {
			return err
		}
		return s.mergeRemote(ctx, tx, c, fresh, remote)
	})
}

// invitationReceipt is what else a receipt of an interview invitation does;
// done says that nothing more is to be taken from it.
func (s *Service) invitationReceipt(ctx context.Context, tx pgx.Tx, tenant string, row store.CalendarEvent, remote graphEvent, sent bool) (done bool, err error) {
	q := store.New(tx)
	if row.Status == "cancelled" {
		// Cancelled in Outlook for an interview deleted with its candidate:
		// nothing is left to manage, and the row holds their address.
		if _, err := s.deps.Sources.Meeting(ctx, tx, "interview", text(row.SourceID)); database.IsNoRows(err) {
			return true, dropInvitation(ctx, tx, row)
		} else if err != nil {
			return true, err
		}
	}
	if !sent {
		return true, nil
	}
	missing, err := saveCandidateResponse(ctx, q, row, remote)
	if err != nil {
		return true, err
	}
	if missing {
		return true, q.MarkCalendarConflict(ctx, store.MarkCalendarConflictParams{ID: row.ID, RemoteKey: remote.key(), RemoteSnapshot: snapshotOf(row, remote), SyncError: ptr(candidateTakenOff)})
	}
	if row.CandidateReminder && row.Status == "active" {
		meeting, err := s.deps.Sources.Meeting(ctx, tx, "interview", text(row.SourceID))
		if err != nil {
			return true, err
		}
		if err := s.queueCandidateReminder(ctx, tx, tenant, row, meeting); err != nil {
			return true, err
		}
	}
	if row.RemoteID == nil {
		_, err = jobqueue.Enqueue(ctx, tx, tenant, api.JobKindCalendarSourceChanged, api.CalendarSourceJob{Kind: "interview", SourceId: text(row.SourceID)})
	}
	return false, err
}

func (s *Service) pushFailure(ctx context.Context, conn *pgx.Conn, p authz.Principal, row store.CalendarEvent, c store.CalendarConnection, cause error) error {
	var provider *providerError
	transient := errors.As(cause, &provider) && (provider.Status == 0 || provider.Status == 429 || provider.Status >= 500)
	if transient {
		delay := provider.Retry
		if delay <= 0 {
			delay = time.Minute
		}
		return jobqueue.Later(s.now().Add(delay))
	}
	logx.From(ctx).Warn("outlook calendar: an appointment was not sent", "error", cause)
	if err := database.InTx(ctx, conn, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.CalendarPushFailed(ctx, store.CalendarPushFailedParams{ID: row.ID, ExpectedVersion: row.Version, SyncError: ptr(pushWords(cause))}); err != nil {
			return err
		}
		if needsReconnect(cause) {
			if _, err := q.FailOutlookRefresh(ctx, store.FailOutlookRefreshParams{ID: c.ID, Sequence: c.SyncSequence, Status: "reconnect", SyncError: ptr(pushWords(cause))}); err != nil {
				return err
			}
			return q.SaveOutlookAvailability(ctx, store.SaveOutlookAvailabilityParams{UserID: c.UserID, ConnectionID: c.ID, Status: "reconnect"})
		}
		return nil
	}); err != nil {
		return err
	}
	return nil
}

// DeadJobHandlers fail an event's push to the calendar whose job ended
// without sending it (cancelled after a restore, or stopped for good):
// pending for ever otherwise. A newer push of it decides instead. A
// calendar's refresh carries on (each refresh queues the next).
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindCalendarPush: m.service.pushDied, api.JobKindCalendarRefresh: refreshDied}
}

// refreshDied queues a calendar's next refresh, five minutes on, when one
// ended without running: its sequence did not move, so it is the chain's.
func refreshDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.CalendarRefreshJob
	if err := job.Decode(&payload); err != nil || payload.ConnectionId == "" {
		return nil //nolint:nilerr // an unreadable job names no calendar
	}
	_, err := jobqueue.ContinueChain(ctx, tx, job, "connectionId", payload.ConnectionId, time.Now().Add(5*time.Minute))
	return err
}

func (s *Service) pushDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.CalendarPushJob
	if err := job.Decode(&payload); err != nil {
		return nil //nolint:nilerr // an unreadable job names no event
	}
	if active, err := jobqueue.Active(ctx, tx, []api.JobKind{api.JobKindCalendarPush}, "eventId", payload.EventId); err != nil || active {
		return err
	}
	why := "Not sent to the calendar: sending it stopped. Send it again."
	if jobqueue.WasCancelledAfterRestore(job) {
		why = "Not sent to the calendar: cancelled after the server was restored. Send it again if it is still needed."
	}
	_, err := store.New(tx).FailPendingPush(ctx, store.FailPendingPushParams{ID: payload.EventId, SyncError: &why})
	return err
}
