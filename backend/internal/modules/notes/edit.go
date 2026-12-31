package notes

// Editing a saved note in place (1.156.0): its writer (Edit notes,
// notes:update), or anyone who may also edit anyone's (notes.any:update),
// changes what was written, who is tagged and who joined. The note keeps
// its id, kind, created_at, writer and record, so it still counts once, on
// the day it was logged, for who it counted for; a client meeting's credit
// moves only with who joined, as before. Its version guards against
// two people overwriting each other. The record's Activity says it was
// edited and which parts, never its words.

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

// edited is what an edit changed.
type edited struct {
	body               bool
	tagged, untagged   []string       // by id
	attendees          map[string]any // AttendeesChange (or the order only); nil when unchanged
	attendeesFrom, now []string
	reminded           []string // days it now reminds of too (YYYY-MM-DD)
	outcome            bool     // how the call ended changed (from the note's to outcomeTo)
	outcomeTo          string
	brief, briefTo     bool // tagged Job brief, or no longer (to briefTo)
}

// changed reports whether the note itself changed: its words, who is tagged
// or who joined (its version moves only then).
func (e edited) changed() bool {
	return e.body || len(e.tagged) > 0 || len(e.untagged) > 0 || e.attendees != nil || e.outcome || e.brief
}

// briefOnly reports whether only the tag Job brief was put on or taken off:
// what was written is as it was, so the note does not say it was edited.
func (e edited) briefOnly() bool {
	rest := e
	rest.brief = false
	return e.brief && !rest.changed()
}

// any reports whether the edit did anything: the note changed, or it
// reminds of more days.
func (e edited) any() bool { return e.changed() || len(e.reminded) > 0 }

// Update edits a note in place: its writer may, or anyone with notes.any:update
// (the route asks for notes:update first).
func (s *Service) Update(ctx context.Context, p authz.Principal, id string, e Edit) (Note, error) {
	var out Note
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		n, err := s.editable(ctx, tx, p, id)
		if err != nil {
			return err
		}
		if n.Version != e.Version {
			return apperr.StaleVersion("note")
		}
		var what edited
		if out, what, err = s.edit(ctx, tx, p, n, e); err != nil || !what.any() {
			return err
		}
		changes := EditChanges(id, n.Kind, what.body, what.tagged, what.untagged, what.attendees, what.reminded)
		if what.outcome {
			changes = WithOutcomeChange(changes, n.Outcome, what.outcomeTo, n.Sensitive)
		}
		if what.brief {
			changes = WithJobBriefChange(changes, what.briefTo)
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "note.updated", EntityType: n.SubjectType, EntityID: n.SubjectID, Changes: changes})
	})
	return out, err
}

// editable reads a note for p to edit: one they may not read is not found
// (the database hides a sensitive note, or one out of their scope), one
// they did not write needs notes.any:update, and some kinds are never edited.
func (s *Service) editable(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (Note, error) {
	n, err := s.changeable(ctx, tx, p, id)
	if err != nil {
		return Note{}, err
	}
	return n, keptAsIs(n)
}

// keptAsIs refuses the kinds that are never edited.
func keptAsIs(n Note) error {
	if !Editable(n.Kind) {
		return apperr.New(api.ErrorCodeNOTENOTEDITABLE, "A whole call as recorded, and WhatsApp messages brought in, stay as they were kept: they cannot be edited.")
	}
	return nil
}

// changeable reads a note p may change: not found when they may not read
// it, refused when they did not write it and may not edit anyone's.
func (s *Service) changeable(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (Note, error) {
	row, err := store.New(tx).GetNote(ctx, id)
	if database.IsNoRows(err) {
		return Note{}, apperr.NotFound("note")
	}
	if err != nil {
		return Note{}, err
	}
	n := fromRow(row)
	if !MayEdit(n, p.UserID, p.Can(api.PermissionNotesAnyUpdate)) {
		return Note{}, apperr.New(api.ErrorCodeFORBIDDEN, "Your role can't edit someone else's note. An admin can allow it in Settings › Roles & access (Edit anyone's notes).").
			WithDetail("permission", string(api.PermissionNotesAnyUpdate))
	}
	return n, nil
}

// edit applies e to n (read in tx, at e's version) and returns it as it is
// now. Nothing changed: nothing is written, the version stays.
func (s *Service) edit(ctx context.Context, tx pgx.Tx, p authz.Principal, n Note, e Edit) (Note, edited, error) {
	q := store.New(tx)
	body := n.Body
	if e.Body != nil {
		body = EditedBody(n.Body, *e.Body)
		e.Body = &body
	}
	errs := CheckEdit(n.Kind, e.Body, e.Mentions, e.Attendees)
	outcome := n.Outcome
	if e.Outcome != nil {
		outcome = *e.Outcome
		errs = append(errs, CheckOutcome(n.Kind, outcome)...)
	}
	brief := n.JobBrief
	if e.JobBrief != nil {
		brief = *e.JobBrief
		errs = append(errs, CheckJobBrief(n.SubjectType, n.Kind, brief)...)
	}
	days, dayErrs, err := s.reminderDays(p, e.Reminders) // as when writing one
	if err != nil {
		return Note{}, edited{}, err
	}
	if err := append(errs, dayErrs...).Err(); err != nil {
		return Note{}, edited{}, err
	}
	// /date (1.184.1): only the days it does not remind of yet, at most 5 in all.
	if days, err = s.newReminderDays(ctx, tx, n.ID, days); err != nil {
		return Note{}, edited{}, err
	}
	var what edited
	what.body = body != n.Body
	what.outcome, what.outcomeTo = outcome != n.Outcome, outcome
	what.brief, what.briefTo = brief != n.JobBrief, brief
	var wasTagged []string
	if e.Mentions != nil {
		rows, err := q.NoteMentions(ctx, []string{n.ID})
		if err != nil {
			return Note{}, what, err
		}
		for _, r := range rows {
			wasTagged = append(wasTagged, r.UserID)
		}
		what.tagged, what.untagged = Diff(wasTagged, Tagged(*e.Mentions))
	}
	if e.Attendees != nil {
		rows, err := q.NoteAttendees(ctx, []string{n.ID})
		if err != nil {
			return Note{}, what, err
		}
		what.attendeesFrom = []string{}
		for _, r := range rows {
			what.attendeesFrom = append(what.attendeesFrom, r.UserID)
		}
		what.now = Attendees(*e.Attendees, n.AuthorID)
		if !slices.Equal(what.attendeesFrom, what.now) {
			if what.attendees = AttendeesChange(what.attendeesFrom, what.now); what.attendees == nil { // only the order changed
				what.attendees = map[string]any{"attendees": map[string]any{"from": what.attendeesFrom, "to": what.now}}
			}
		}
	}
	if !what.changed() { // its words, tags and who joined as they were: reminders only, if any
		if what.reminded, err = s.remindOf(ctx, tx, p, n, days); err != nil {
			return Note{}, what, err
		}
		out, err := s.withNames(ctx, tx, n)
		return out, what, err
	}
	editor := p.Name
	if editor == "" {
		editor = p.Email
	}
	// From the version read only: someone else's edit saved meanwhile is refused, not overwritten.
	row, err := q.EditNote(ctx, store.EditNoteParams{ID: n.ID, Version: n.Version, Body: body, Outcome: optional(outcome), JobBrief: brief, BriefOnly: what.briefOnly(), EditedByName: editor})
	if database.IsNoRows(err) {
		return Note{}, what, apperr.StaleVersion("note")
	}
	if err != nil {
		return Note{}, what, err
	}
	// Its reminders (/date) take the first line as edited: never the words the writer took out; a call back's say so.
	if title := ReminderTitleOf(body, n.Sensitive, outcome); (what.body || what.outcome) && s.retitle != nil &&
		title != ReminderTitleOf(n.Body, n.Sensitive, n.Outcome) {
		if err := s.retitle(ctx, tx, n.ID, title); err != nil {
			return Note{}, what, err
		}
	}
	if what.brief && !brief { // no job uses it any more
		if err := s.noLongerBrief(ctx, tx, n.ID); err != nil {
			return Note{}, what, err
		}
	}
	d := Draft{SubjectType: n.SubjectType, SubjectID: n.SubjectID, Kind: n.Kind, Sensitive: n.Sensitive}
	if len(what.tagged) > 0 { // only those newly tagged are checked, and told (their tag is new)
		d.Mentions = what.tagged
		if _, err := s.tag(ctx, tx, p, d, n.ID); err != nil {
			return Note{}, what, err
		}
	}
	if len(what.untagged) > 0 {
		if err := q.DeleteMentions(ctx, store.DeleteMentionsParams{NoteID: n.ID, UserIds: what.untagged}); err != nil {
			return Note{}, what, err
		}
	}
	if what.attendees != nil { // those who stay on it were told when they were listed: only the new ones are now
		if _, off := Diff(what.attendeesFrom, what.now); len(off) > 0 {
			if err := q.DeleteAttendees(ctx, store.DeleteAttendeesParams{NoteID: n.ID, UserIds: off}); err != nil {
				return Note{}, what, err
			}
		}
		d.Attendees = what.now
		if _, err := s.join(ctx, tx, p, d, n.ID, n.AuthorID, what.attendeesFrom); err != nil {
			return Note{}, what, err
		}
	}
	now := fromRow(row)
	if what.reminded, err = s.remindOf(ctx, tx, p, now, days); err != nil { // titled with its words as edited
		return Note{}, what, err
	}
	out, err := s.withNames(ctx, tx, now)
	return out, what, err
}

// withNames is a note with who was tagged in it and who joined it, the file a
// reference check was recorded from and its replies: the note as GET
// /v1/notes has it.
func (s *Service) withNames(ctx context.Context, tx pgx.Tx, n Note) (Note, error) {
	one := []Note{n}
	if err := s.mentionsOf(ctx, tx, one); err != nil {
		return Note{}, err
	}
	if err := s.attendeesOf(ctx, tx, one); err != nil {
		return Note{}, err
	}
	if err := s.filesOf(ctx, tx, one); err != nil {
		return Note{}, err
	}
	err := s.repliesOf(ctx, tx, one)
	return one[0], err
}
