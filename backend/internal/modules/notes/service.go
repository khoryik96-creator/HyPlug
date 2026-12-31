package notes

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/ratelimit"
)

const activityLimit = 200

// Service holds the notes use cases.
type Service struct {
	pool     *pgxpool.Pool
	subjects Subjects
	users    Users
	touch    map[string]Touch
	deleted  []Deleted
	unbrief  Deleted // a call no longer tagged Job brief (WhenNoLongerBrief)
	remind   Remind
	reminded Reminded
	retitle  Retitle
	reached  Reached        // being in touch otherwise than by a note (1.287.0)
	files    ReferenceFiles // where a reference check's file is kept (1.158.0)
	// learnable says which records' calls the outcome model may learn from (1.195.0).
	learnable Learnable
	// suggestions counts the outcome suggestions each person had read (SuggestPerMinute, SuggestPerDay).
	suggestions *ratelimit.Limiter
	// ai summarises full calls (1.203.0); nil: never.
	ai AI
}

// Create writes a note on an existing record, and with it the whole call it
// was taken from when there is one (transcript: its own sensitive note). One
// already kept under its save key is answered, never kept twice.
func (s *Service) Create(ctx context.Context, p authz.Principal, in Draft, transcript string) (Note, error) {
	transcript = strings.TrimSpace(transcript)
	if transcript != "" && !MayKeepCall(p) {
		return Note{}, NoTranscript()
	}
	in.savePrint = printOf(in, transcript)
	call := Draft{SubjectType: in.SubjectType, SubjectID: in.SubjectID, Kind: KindTranscript, Body: transcript, forSummary: s.callForSummary(transcript)}
	if in.Kind == KindTranscript { // the note is the call
		in.forSummary = s.callForSummary(in.Body)
	}
	var out Note
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		saved, err := s.savedAlready(ctx, tx, in)
		if err != nil {
			return err
		}
		if saved != nil { // sent again: the call kept the first time
			out = *saved
			return nil
		}
		if out, err = s.createIn(ctx, tx, p, in); err != nil || transcript == "" {
			return err
		}
		_, err = s.createIn(ctx, tx, p, call)
		return err
	})
	return out, err
}

// MayKeepCall reports whether p may keep (and read) a whole call: a
// sensitive note with the salary talk in it.
func MayKeepCall(p authz.Principal) bool {
	return p.Can(api.PermissionNotesSensitiveRead) && p.Can(api.PermissionCandidatesCompensationRead)
}

// NoTranscript is the answer to someone who may not keep a whole call.
func NoTranscript() error {
	return apperr.New(api.ErrorCodeFORBIDDEN,
		"Your role may not keep the whole call: it is a sensitive note with the salary talk in it (it needs notes.sensitive:read and candidates.compensation:read).")
}

// createIn writes a note in the caller's transaction.
func (s *Service) createIn(ctx context.Context, tx pgx.Tx, p authz.Principal, in Draft) (Note, error) {
	d, errs := Normalize(in, p.Can(api.PermissionNotesSensitiveRead))
	days, dayErrs, err := s.reminderDays(p, d.Reminders)
	if err != nil {
		return Note{}, err
	}
	d.Reminders = days
	errs = append(errs, dayErrs...)
	if err := errs.Err(); err != nil {
		return Note{}, err
	}
	if d.Kind == KindTranscript && !MayKeepCall(p) {
		return Note{}, NoTranscript()
	}
	if err := s.requireSubject(ctx, tx, d.SubjectType, d.SubjectID); err != nil {
		return Note{}, err
	}
	author := p.Name
	if author == "" {
		author = p.Email
	}
	var authorID *string // nil: whoever is at work
	if d.ImportedFrom != "" {
		authorID = &p.UserID // an import working by itself copies it for whoever brought the person in
	}
	row, err := store.New(tx).InsertNote(ctx, store.InsertNoteParams{
		SubjectType: d.SubjectType, SubjectID: d.SubjectID, Kind: d.Kind, Body: d.Body, Sensitive: d.Sensitive, AuthorID: authorID, AuthorName: author,
		Outcome: optional(d.Outcome), JobBrief: d.JobBrief, ImportedFrom: optional(d.ImportedFrom), WrittenAt: d.WrittenAt,
		SaveKey: optional(d.SaveKey), SavePrint: optional(d.savePrint),
	})
	if err != nil {
		return Note{}, err
	}
	if touch := s.touch[d.SubjectType]; touch != nil && d.ImportedFrom == "" { // a copied note is no new work on the record
		if err := touch(ctx, tx, d.SubjectID); err != nil {
			return Note{}, err
		}
	}
	n := fromRow(row)
	if n.Mentions, err = s.tag(ctx, tx, p, d, row.ID); err != nil {
		return Note{}, err
	}
	if n.Attendees, err = s.join(ctx, tx, p, d, row.ID, p.UserID, nil); err != nil {
		return Note{}, err
	}
	reminded, err := s.remindOf(ctx, tx, p, n, d.Reminders)
	if err != nil {
		return Note{}, err
	}
	if d.Kind == KindTranscript { // a full call is summarised by the AI, when there is one
		sum, err := s.summarizeNew(ctx, tx, n, d.forSummary)
		if err != nil {
			return Note{}, err
		}
		n.Summary = &sum
	}
	// The note's text is not copied into the audit log (it may be sensitive).
	changes := map[string]any{"noteId": row.ID, "kind": d.Kind, "sensitive": d.Sensitive}
	if d.ImportedFrom != "" { // copied from there (Bring into HyPlug), dated as it was written there
		changes["importedFrom"] = d.ImportedFrom
	}
	if d.Outcome != "" { // how the call ended: the outcome only
		changes["outcome"] = d.Outcome
	}
	if d.JobBrief {
		changes["jobBrief"] = true
	}
	if len(reminded) > 0 {
		changes["reminders"] = reminded
	}
	if len(n.Mentions) > 0 {
		tagged := make([]string, len(n.Mentions))
		for i, m := range n.Mentions {
			tagged[i] = m.UserID
		}
		changes["mentions"] = tagged
	}
	if len(n.Attendees) > 0 { // who joined, by id
		joined := make([]string, len(n.Attendees))
		for i, m := range n.Attendees {
			joined[i] = m.UserID
		}
		changes["attendees"] = joined
	}
	return n, audit.Record(ctx, tx, audit.Entry{Action: "note.created", EntityType: d.SubjectType, EntityID: d.SubjectID, Changes: changes})
}

// List returns a record's notes the user may read, newest first, and how many
// sensitive ones were left out.
func (s *Service) List(ctx context.Context, p authz.Principal, subjectType, subjectID string) ([]Note, int, error) {
	var out []Note
	var hidden int32
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		// A record the user may not see has no notes for them (and no count of hidden ones).
		if err := s.requireSubject(ctx, tx, subjectType, subjectID); err != nil {
			return err
		}
		q := store.New(tx)
		rows, err := q.ListNotes(ctx, store.ListNotesParams{SubjectType: subjectType, SubjectID: subjectID})
		if err != nil {
			return err
		}
		out = make([]Note, len(rows))
		for i, r := range rows {
			out[i] = fromRow(r)
		}
		if err := s.mentionsOf(ctx, tx, out); err != nil {
			return err
		}
		if err := s.attendeesOf(ctx, tx, out); err != nil {
			return err
		}
		if err := s.filesOf(ctx, tx, out); err != nil {
			return err
		}
		if err := s.summariesOf(ctx, tx, out); err != nil {
			return err
		}
		if err := s.repliesOf(ctx, tx, out); err != nil {
			return err
		}
		hidden, err = q.HiddenSensitiveNotes(ctx, store.HiddenSensitiveNotesParams{SubjectType: subjectType, SubjectID: subjectID})
		return err
	})
	return out, int(hidden), err
}

// Delete removes a note, with its replies: the author's own, or any with
// notes.any:delete (the route asks for notes:delete first).
// A reference check recorded from a file takes its file with it.
func (s *Service) Delete(ctx context.Context, p authz.Principal, id string) error {
	after := func() {}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.GetNote(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("note")
		}
		if err != nil {
			return err
		}
		n := fromRow(row)
		if !MayDelete(n, p.UserID, p.Can(api.PermissionNotesAnyDelete)) {
			return apperr.New(api.ErrorCodeFORBIDDEN, "Your role can't delete someone else's note. An admin can allow it in Settings › Roles & access (Delete anyone's notes).").
				WithDetail("permission", string(api.PermissionNotesAnyDelete))
		}
		if after, err = s.removeFileOf(ctx, tx, id); err != nil {
			return err
		}
		replies, err := q.CountReplies(ctx, id)
		if err != nil {
			return err
		}
		if n.JobBrief { // while the jobs that use it still name it
			if err := s.noLongerBrief(ctx, tx, id); err != nil {
				return err
			}
		}
		if _, err := q.DeleteNote(ctx, id); err != nil {
			return err
		}
		for _, told := range s.deleted {
			if err := told(ctx, tx, id); err != nil {
				return err
			}
		}
		changes := map[string]any{"noteId": id, "kind": n.Kind}
		if replies > 0 { // they go with it
			changes["replies"] = replies
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "note.deleted", EntityType: n.SubjectType, EntityID: n.SubjectID, Changes: changes})
	})
	if err == nil {
		after() // its file's stored copies, once nothing refers to them
	}
	return err
}

// Activity returns what changed on a record, newest first, with who did it.
func (s *Service) Activity(ctx context.Context, p authz.Principal, entityType, entityID string) ([]Activity, error) {
	var out []Activity
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		entries, err := audit.List(ctx, tx, entityType, entityID, activityLimit)
		if err != nil {
			return err
		}
		ids := make([]string, len(entries))
		for i, e := range entries {
			ids[i] = e.ActorID
		}
		names, err := s.users.UserNames(ctx, tx, ids)
		if err != nil {
			return err
		}
		out = make([]Activity, len(entries))
		canSensitive := p.Can(api.PermissionNotesSensitiveRead)
		for i, e := range entries {
			name := names[e.ActorID]
			if name == "" {
				name = "System"
			}
			out[i] = Activity{ID: e.ID, Action: e.Action, ActorName: name, Changes: OutcomeSeenBy(e.Changes, canSensitive), At: e.CreatedAt}
		}
		return nil
	})
	return out, err
}

func (s *Service) requireSubject(ctx context.Context, tx pgx.Tx, subjectType, subjectID string) error {
	exists, known := s.subjects[subjectType]
	var errs apperr.FieldErrors
	if !known {
		errs.Add("subjectType", "notes cannot be written on this kind of record")
		return errs.Err()
	}
	ok, err := exists(ctx, tx, subjectID)
	if err != nil {
		return err
	}
	if !ok {
		errs.Add("subjectId", "no such "+subjectType)
	}
	return errs.Err()
}

func fromRow(r store.Note) Note {
	n := Note{
		ID: r.ID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, Kind: r.Kind, Body: r.Body,
		Sensitive: r.Sensitive, AuthorID: r.AuthorID, AuthorName: r.AuthorName, CreatedAt: r.CreatedAt,
		Version: r.Version, EditedAt: r.EditedAt, Outcome: deref(r.Outcome), JobBrief: r.JobBrief, ImportedFrom: deref(r.ImportedFrom),
	}
	if r.EditedBy != nil && r.EditedByName != nil {
		n.EditedBy = &Mention{UserID: *r.EditedBy, Name: *r.EditedByName}
	}
	return n
}

// optional is a text kept as null when empty.
func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
