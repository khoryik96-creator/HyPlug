package notes

// Who else joined a client meeting or an internal interview (1.155.0). Each
// is credited with it on their dashboard and in reports, as its writer is,
// and is told so in their bell, by whoever listed them (1.296.0).
// Only those who may read the note can be listed: each is checked as
// themselves, as a teammate tagged with @ is (whyNot). Who joined is kept
// beside the note (note_attendee) and goes with it; its writer (Edit notes),
// or anyone who may edit anyone's (notes.any:update), can change it later.

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// join checks who joined a note like d (written by authorID; its kind and
// how many already checked) and keeps them with it (noteID, in tx), listed by
// p, who their bell says did. Anyone in kept was listed on it before and
// stays without being checked again: a colleague who has since left, or lost
// access, keeps the credit for a meeting they did join, and the note can
// still be changed. Nor are they told again: only their place in the list moves.
func (s *Service) join(ctx context.Context, tx pgx.Tx, p authz.Principal, d Draft, noteID, authorID string, kept []string) ([]Mention, error) {
	ids := Attendees(d.Attendees, authorID)
	if len(ids) == 0 {
		return []Mention{}, nil
	}
	names, err := s.users.UserNames(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	var errs apperr.FieldErrors
	out := make([]Mention, 0, len(ids))
	for _, id := range ids {
		if slices.Contains(kept, id) {
			out = append(out, Mention{UserID: id, Name: names[id]})
			continue
		}
		why, _, err := s.whyNot(ctx, tx, id, names[id], d)
		if err != nil {
			return nil, err
		}
		if why != "" {
			errs.Add("attendees", why)
			continue
		}
		out = append(out, Mention{UserID: id, Name: names[id]})
	}
	if err := errs.Err(); err != nil {
		return nil, err
	}
	q := store.New(tx)
	if len(kept) > 0 {
		if err := q.OrderAttendees(ctx, store.OrderAttendeesParams{NoteID: noteID, UserIds: ids}); err != nil {
			return nil, err
		}
	}
	return out, q.InsertAttendees(ctx, store.InsertAttendeesParams{NoteID: noteID, UserIds: ids, Kept: kept, AddedBy: &p.UserID, AddedByName: called(p)})
}

// JoinedSince returns the client meetings and internal interviews a colleague
// listed the user on as having joined since then, newest first, as the user
// in tx may see them. Not one that tags them with @ as well (MentionsOf has
// it), nor one they listed themselves on.
func (m *Module) JoinedSince(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]Mentioned, error) {
	rows, err := store.New(tx).JoinedSince(ctx, store.JoinedSinceParams{UserID: userID, Since: since})
	out := make([]Mentioned, len(rows))
	for i, r := range rows {
		out[i] = Mentioned{NoteID: r.ID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, Kind: r.Kind, Excerpt: r.Excerpt,
			AuthorName: r.AddedByName, Joined: true, Sensitive: r.Sensitive, At: r.CreatedAt}
	}
	return out, err
}

// SetAttendees replaces who joined a client meeting or internal interview:
// its writer may (Edit notes), or anyone with notes.any:update. It is an
// edit of the note (edit.go): its version goes up and it says who changed
// it. The record's Activity says who was added and who taken off.
func (s *Service) SetAttendees(ctx context.Context, p authz.Principal, noteID string, ids []string) (Note, error) {
	var out Note
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		n, err := s.changeable(ctx, tx, p, noteID)
		if err != nil {
			return err
		}
		if !MayHaveAttendees(n.Kind) { // a transcript or WhatsApp messages too: 400, as before edits (1.156.0)
			return apperr.Validation(apperr.FieldErrors{{Field: "attendees", Message: "only a client meeting or an internal interview has people who joined it"}})
		}
		if err := keptAsIs(n); err != nil {
			return err
		}
		var what edited
		if out, what, err = s.edit(ctx, tx, p, n, Edit{Version: n.Version, Attendees: &ids}); err != nil || what.attendees == nil {
			return err // nothing changed, nothing written
		}
		changes := what.attendees
		changes["noteId"], changes["kind"] = noteID, n.Kind
		return audit.Record(ctx, tx, audit.Entry{Action: "note.attendees_changed", EntityType: n.SubjectType, EntityID: n.SubjectID, Changes: changes})
	})
	return out, err
}

// attendeesOf fills in who joined each note (as the reader may see them: the
// database hides who joined a note they may not read).
func (s *Service) attendeesOf(ctx context.Context, tx pgx.Tx, notes []Note) error {
	ids := make([]string, len(notes))
	at := make(map[string]int, len(notes))
	for i, n := range notes {
		ids[i] = n.ID
		at[n.ID] = i
		notes[i].Attendees = []Mention{}
	}
	if len(ids) == 0 {
		return nil
	}
	rows, err := store.New(tx).NoteAttendees(ctx, ids)
	if err != nil || len(rows) == 0 {
		return err
	}
	users := make([]string, len(rows))
	for i, r := range rows {
		users[i] = r.UserID
	}
	names, err := s.users.UserNames(ctx, tx, users)
	if err != nil {
		return err
	}
	for _, r := range rows {
		if i, ok := at[r.NoteID]; ok {
			notes[i].Attendees = append(notes[i].Attendees, Mention{UserID: r.UserID, Name: names[r.UserID]})
		}
	}
	return nil
}
