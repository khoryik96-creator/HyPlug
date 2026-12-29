package notes

// Teammates tagged with @ in a note (1.114.0). Only those who may read the
// note can be tagged: each is checked as themselves (their role, and their
// candidate scope through the record's own module), in the caller's
// transaction. Who was tagged is kept beside the note (note_mention) and goes
// with it; the bell and the morning email read it (MentionsOf).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Mentionable returns the active teammates, p among them, who may read notes
// on a record, by name.
func (s *Service) Mentionable(ctx context.Context, p authz.Principal, subjectType, subjectID string) ([]Mentionable, error) {
	out := []Mentionable{}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if err := s.requireSubject(ctx, tx, subjectType, subjectID); err != nil {
			return err
		}
		team, err := s.users.Teammates(ctx, tx)
		if err != nil {
			return err
		}
		for _, u := range team { // you too (1.129.0): a note to remind yourself
			why, who, err := s.whyNot(ctx, tx, u.ID, u.Name, Draft{SubjectType: subjectType, SubjectID: subjectID})
			if err != nil {
				return err
			}
			if why == "" {
				out = append(out, Mentionable{ID: u.ID, Name: u.Name, SeesSensitive: who.Can(api.PermissionNotesSensitiveRead)})
			}
		}
		return nil
	})
	return out, err
}

// tag checks the teammates a note tags and keeps them with it (noteID, just
// written in tx).
func (s *Service) tag(ctx context.Context, tx pgx.Tx, p authz.Principal, d Draft, noteID string) ([]Mention, error) {
	ids := Tagged(d.Mentions)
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
		why, _, err := s.whyNot(ctx, tx, id, names[id], d)
		if err != nil {
			return nil, err
		}
		if why != "" {
			errs.Add("mentions", why)
			continue
		}
		out = append(out, Mention{UserID: id, Name: names[id]})
	}
	if err := errs.Err(); err != nil {
		return nil, err
	}
	// Who tagged them: the writer, or an owner or admin editing someone
	// else's note (their bell names who did).
	var by, byName *string
	if p.UserID != "" {
		name := called(p)
		by, byName = &p.UserID, &name
	}
	return out, store.New(tx).InsertMentions(ctx, store.InsertMentionsParams{NoteID: noteID, UserIds: ids, TaggedBy: by, TaggedByName: byName})
}

// called is how someone else's bell names p: their name, or their email
// while they have none.
func called(p authz.Principal) string {
	if p.Name == "" {
		return p.Email
	}
	return p.Name
}

// whyNot says why a teammate may not be tagged in a note like d ("" when
// they may), checked as them; and who they are as the app acts for them.
func (s *Service) whyNot(ctx context.Context, tx pgx.Tx, userID, name string, d Draft) (string, authz.Principal, error) {
	who, active, err := s.users.PrincipalFor(ctx, tx, userID)
	if err != nil {
		return "", who, err
	}
	if !active || name == "" {
		return "is not an active teammate: " + userID, who, nil
	}
	sees := false
	if who.Can(api.PermissionNotesRead) {
		err = database.AsPrincipal(ctx, tx, who, func() error {
			var err error
			sees, err = s.subjects[d.SubjectType](ctx, tx, d.SubjectID)
			return err
		})
	}
	return CannotRead(name, who, sees, d), who, err
}

// mentionsOf fills in who was tagged in each note (as the reader may see
// them: the database hides the tags of a note they may not read).
func (s *Service) mentionsOf(ctx context.Context, tx pgx.Tx, notes []Note) error {
	ids := make([]string, len(notes))
	for i, n := range notes {
		ids[i] = n.ID
		notes[i].Mentions = []Mention{}
	}
	if len(ids) == 0 {
		return nil
	}
	rows, err := store.New(tx).NoteMentions(ctx, ids)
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
	at := make(map[string]int, len(notes))
	for i, n := range notes {
		at[n.ID] = i
	}
	for _, r := range rows {
		if i, ok := at[r.NoteID]; ok {
			notes[i].Mentions = append(notes[i].Mentions, Mention{UserID: r.UserID, Name: names[r.UserID]})
		}
	}
	return nil
}

// Mentioned is a note that tags a user, or a client meeting or internal
// interview they were listed on as having joined (Joined): the start of it,
// for the bell. AuthorName is who tagged or listed them (the writer, or
// whoever did in an edit).
type Mentioned struct {
	NoteID, SubjectType, SubjectID, Kind, Excerpt, AuthorName string
	Joined                                                    bool // listed as having joined it (JoinedSince), not tagged with @
	Yourself                                                  bool // the user tagged themselves (a reminder)
	Sensitive                                                 bool
	At                                                        time.Time
}

// MentionsOf returns the notes that tag a user, written since then, newest
// first, as the user in tx may see them.
func (m *Module) MentionsOf(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]Mentioned, error) {
	rows, err := store.New(tx).MentionsOf(ctx, store.MentionsOfParams{UserID: userID, Since: since})
	out := make([]Mentioned, len(rows))
	for i, r := range rows {
		out[i] = Mentioned{NoteID: r.ID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, Kind: r.Kind, Excerpt: r.Excerpt,
			AuthorName: r.TaggedByName, Yourself: r.TaggedBy == userID, Sensitive: r.Sensitive, At: r.CreatedAt}
	}
	return out, err
}

// Tagging returns some notes with what each is on now and who tagged the
// user there (Yourself: they did; AuthorName "": no longer tagged), as the
// user in tx may see them; those deleted or hidden are left out. Never a
// note's words.
func (m *Module) Tagging(ctx context.Context, tx pgx.Tx, userID string, ids []string) ([]Mentioned, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).NotesTagging(ctx, store.NotesTaggingParams{UserID: userID, Ids: ids})
	out := make([]Mentioned, len(rows))
	for i, r := range rows {
		out[i] = Mentioned{NoteID: r.ID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, AuthorName: r.TaggedByName, Yourself: r.TaggedBy == userID}
	}
	return out, err
}
