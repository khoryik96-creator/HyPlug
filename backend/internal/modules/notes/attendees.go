package notes

// Who else joined a client meeting or an internal interview (1.155.0). Each
// is credited with it on their dashboard and in reports, as its writer is.
// Only those who may read the note can be listed: each is checked as
// themselves, as a teammate tagged with @ is (whyNot). Who joined is kept
// beside the note (note_attendee) and goes with it; its writer, or anyone
// with notes:manage, can change it later.

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// join checks who joined a note like d (written by authorID; its kind and
// how many already checked) and keeps them with it (noteID, in tx). Anyone
// in kept was listed on it before and stays without being checked again: a
// colleague who has since left, or lost access, keeps the credit for a
// meeting they did join, and the note can still be changed.
func (s *Service) join(ctx context.Context, tx pgx.Tx, d Draft, noteID, authorID string, kept map[string]bool) ([]Mention, error) {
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
		if kept[id] {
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
	return out, store.New(tx).InsertAttendees(ctx, store.InsertAttendeesParams{NoteID: noteID, UserIds: ids})
}

// SetAttendees replaces who joined a client meeting or internal interview:
// its writer may, or anyone with notes:manage. The record's Activity says
// who was added and who taken off.
func (s *Service) SetAttendees(ctx context.Context, p authz.Principal, noteID string, ids []string) (Note, error) {
	var out Note
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.GetNote(ctx, noteID)
		if database.IsNoRows(err) {
			return apperr.NotFound("note")
		}
		if err != nil {
			return err
		}
		n := fromRow(row)
		if !MayDelete(n, p.UserID, p.Can(api.PermissionNotesManage)) {
			return apperr.New(api.ErrorCodeFORBIDDEN, "Only whoever wrote it (or an owner or admin) can change who joined.")
		}
		if !MayHaveAttendees(n.Kind) {
			return apperr.Validation(apperr.FieldErrors{{Field: "attendees", Message: "only a client meeting or an internal interview has people who joined it"}})
		}
		if err := CheckAttendees(n.Kind, ids).Err(); err != nil {
			return err
		}
		before, err := q.NoteAttendees(ctx, []string{noteID})
		if err != nil {
			return err
		}
		was := make([]string, len(before))
		kept := make(map[string]bool, len(before))
		for i, r := range before {
			was[i], kept[r.UserID] = r.UserID, true
		}
		after := Attendees(ids, n.AuthorID)
		if !slices.Equal(was, after) {
			if err := q.DeleteAttendees(ctx, noteID); err != nil {
				return err
			}
			d := Draft{SubjectType: n.SubjectType, SubjectID: n.SubjectID, Kind: n.Kind, Sensitive: n.Sensitive, Attendees: ids}
			if _, err := s.join(ctx, tx, d, noteID, n.AuthorID, kept); err != nil {
				return err
			}
		}
		one := []Note{n}
		if err := s.attendeesOf(ctx, tx, one); err != nil {
			return err
		}
		if err := s.mentionsOf(ctx, tx, one); err != nil {
			return err
		}
		out = one[0]
		if slices.Equal(was, after) {
			return nil // nothing changed, nothing written
		}
		changes := AttendeesChange(was, after)
		if changes == nil { // only the order changed
			changes = map[string]any{"attendees": map[string]any{"from": was, "to": after}}
		}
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
