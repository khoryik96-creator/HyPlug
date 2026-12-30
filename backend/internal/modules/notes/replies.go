package notes

// Replies under a note (1.305.0): anyone who may write notes answers one they
// can read, on any record and whatever its kind. A reply is as visible as its
// note (the database hides it with it) and goes with it. Everyone in the
// note's conversation is told of it in their bell (TellOfReply writes down
// who, RepliesTo reads it), and whom it tags as a tag in a note tells them
// (MentionsOf).

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Reply writes p's reply under a note they can read. Its words are never in
// the audit log, which says on the record that there is one.
func (s *Service) Reply(ctx context.Context, p authz.Principal, noteID, body string, mentions []string) (Reply, error) {
	body = strings.TrimSpace(body)
	if err := CheckReply(&body, mentions).Err(); err != nil {
		return Reply{}, err
	}
	var out Reply
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		n, err := s.answered(ctx, tx, noteID)
		if err != nil {
			return err
		}
		q := store.New(tx)
		if err := q.LockReplies(ctx, noteID); err != nil {
			return err
		}
		have, err := q.CountReplies(ctx, noteID)
		if err != nil {
			return err
		}
		if have >= MaxReplies {
			return apperr.Validation(apperr.FieldErrors{{Field: "body", Message: fmt.Sprintf("this note has %d replies already: write a new note", MaxReplies)}})
		}
		row, err := q.InsertReply(ctx, store.InsertReplyParams{NoteID: noteID, Body: body, AuthorName: called(p)})
		if database.IsForeignKeyViolation(err) { // the note was deleted this very moment
			return apperr.NotFound("note")
		}
		if err != nil {
			return err
		}
		out = replyFromRow(row)
		if err := q.TellOfReply(ctx, store.TellOfReplyParams{ReplyID: out.ID, NoteID: noteID}); err != nil { // before it tags anyone: a tag tells by itself
			return err
		}
		if touch := s.touch[n.SubjectType]; touch != nil { // someone is at work on the record
			if err := touch(ctx, tx, n.SubjectID); err != nil {
				return err
			}
		}
		if out.Mentions, err = s.tagInReply(ctx, tx, p, n, out.ID, Tagged(mentions)); err != nil {
			return err
		}
		changes := map[string]any{"noteId": n.ID, "replyId": out.ID, "kind": n.Kind}
		if len(out.Mentions) > 0 {
			changes["mentions"] = Tagged(mentions)
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "note.reply_created", EntityType: n.SubjectType, EntityID: n.SubjectID, Changes: changes})
	})
	return out, err
}

// EditReply changes a reply's words and whom it tags: its writer may, or
// anyone with notes.any:update (the route asks for notes:update first).
func (s *Service) EditReply(ctx context.Context, p authz.Principal, noteID, replyID string, e ReplyEdit) (Reply, error) {
	if e.Body != nil {
		body := strings.TrimSpace(*e.Body)
		e.Body = &body
	}
	var tags []string
	if e.Mentions != nil {
		tags = Tagged(*e.Mentions)
	}
	if err := CheckReply(e.Body, tags).Err(); err != nil {
		return Reply{}, err
	}
	var out Reply
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		n, r, err := s.replyOn(ctx, tx, noteID, replyID)
		if err != nil {
			return err
		}
		if !r.MayChange(p.UserID, p.Can(api.PermissionNotesAnyUpdate)) {
			return apperr.New(api.ErrorCodeFORBIDDEN, "Your role can't edit someone else's reply. An admin can allow it in Settings › Roles & access (Edit anyone's notes).").
				WithDetail("permission", string(api.PermissionNotesAnyUpdate))
		}
		if r.Version != e.Version {
			return apperr.StaleVersion("reply")
		}
		was := make([]string, len(r.Mentions))
		for i, m := range r.Mentions {
			was[i] = m.UserID
		}
		var tagged, untagged []string
		if e.Mentions != nil {
			tagged, untagged = Diff(was, tags)
		}
		body := r.Body
		if e.Body != nil {
			body = *e.Body
		}
		if body == r.Body && len(tagged) == 0 && len(untagged) == 0 { // nothing changed, nothing written
			out = r
			return nil
		}
		q := store.New(tx)
		// From the version read only: someone else's edit saved meanwhile is refused, not overwritten.
		row, err := q.EditReply(ctx, store.EditReplyParams{ID: r.ID, Version: r.Version, Body: body, EditedByName: called(p)})
		if database.IsNoRows(err) {
			return apperr.StaleVersion("reply")
		}
		if err != nil {
			return err
		}
		if _, err := s.tagInReply(ctx, tx, p, n, r.ID, tagged); err != nil { // only those newly tagged are checked, and told
			return err
		}
		if len(untagged) > 0 {
			if err := q.DeleteReplyMentions(ctx, store.DeleteReplyMentionsParams{ReplyID: r.ID, UserIds: untagged}); err != nil {
				return err
			}
		}
		now := []Reply{replyFromRow(row)}
		if err := s.namesIn(ctx, tx, now); err != nil {
			return err
		}
		out = now[0]
		changes := EditChanges(n.ID, n.Kind, body != r.Body, tagged, untagged, nil, nil)
		changes["replyId"] = r.ID
		return audit.Record(ctx, tx, audit.Entry{Action: "note.reply_updated", EntityType: n.SubjectType, EntityID: n.SubjectID, Changes: changes})
	})
	return out, err
}

// DeleteReply removes a reply: its writer's own, or any with notes.any:delete
// (the route asks for notes:delete first).
func (s *Service) DeleteReply(ctx context.Context, p authz.Principal, noteID, replyID string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		n, r, err := s.replyOn(ctx, tx, noteID, replyID)
		if err != nil {
			return err
		}
		if !r.MayChange(p.UserID, p.Can(api.PermissionNotesAnyDelete)) {
			return apperr.New(api.ErrorCodeFORBIDDEN, "Your role can't delete someone else's reply. An admin can allow it in Settings › Roles & access (Delete anyone's notes).").
				WithDetail("permission", string(api.PermissionNotesAnyDelete))
		}
		gone, err := store.New(tx).DeleteReply(ctx, r.ID)
		if err == nil && gone == 0 { // someone else deleted it this very moment
			err = apperr.NotFound("reply")
		}
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "note.reply_deleted", EntityType: n.SubjectType, EntityID: n.SubjectID,
			Changes: map[string]any{"noteId": n.ID, "replyId": r.ID, "kind": n.Kind}})
	})
}

// answered reads the note a reply is under, as the user in tx: not found when
// they may not read it, or no longer see its record (it is in the Bin).
func (s *Service) answered(ctx context.Context, tx pgx.Tx, noteID string) (Note, error) {
	row, err := store.New(tx).GetNote(ctx, noteID)
	if database.IsNoRows(err) {
		return Note{}, apperr.NotFound("note")
	}
	if err != nil {
		return Note{}, err
	}
	n := fromRow(row)
	sees, err := s.subjects[n.SubjectType](ctx, tx, n.SubjectID)
	if err == nil && !sees {
		err = apperr.NotFound("note")
	}
	return n, err
}

// replyOn reads a reply, with whom it tags, and the note it is under.
func (s *Service) replyOn(ctx context.Context, tx pgx.Tx, noteID, replyID string) (Note, Reply, error) {
	n, err := s.answered(ctx, tx, noteID)
	if err != nil {
		return n, Reply{}, err
	}
	row, err := store.New(tx).GetReply(ctx, store.GetReplyParams{ID: replyID, NoteID: noteID})
	if database.IsNoRows(err) {
		return n, Reply{}, apperr.NotFound("reply")
	}
	if err != nil {
		return n, Reply{}, err
	}
	one := []Reply{replyFromRow(row)}
	err = s.namesIn(ctx, tx, one)
	return n, one[0], err
}

// tagInReply checks the teammates a reply tags (those who may read its note
// may be) and keeps them with it (replyID, just written in tx).
func (s *Service) tagInReply(ctx context.Context, tx pgx.Tx, p authz.Principal, n Note, replyID string, ids []string) ([]Mention, error) {
	out, err := s.taggable(ctx, tx, ids, Draft{SubjectType: n.SubjectType, SubjectID: n.SubjectID, Kind: n.Kind, Sensitive: n.Sensitive})
	if err != nil || len(ids) == 0 {
		return out, err
	}
	return out, store.New(tx).InsertReplyMentions(ctx, store.InsertReplyMentionsParams{ReplyID: replyID, UserIds: ids, TaggedByName: called(p)})
}

// repliesOf fills in what was replied under each note, oldest first (as the
// reader may see them: the database hides the replies of a note they may not
// read).
func (s *Service) repliesOf(ctx context.Context, tx pgx.Tx, notes []Note) error {
	if len(notes) == 0 {
		return nil
	}
	ids := make([]string, len(notes))
	at := make(map[string]int, len(notes))
	for i, n := range notes {
		ids[i], at[n.ID] = n.ID, i
	}
	rows, err := store.New(tx).NoteReplies(ctx, ids)
	if err != nil || len(rows) == 0 {
		return err
	}
	replies := make([]Reply, len(rows))
	for i, r := range rows {
		replies[i] = replyFromRow(r)
	}
	if err := s.namesIn(ctx, tx, replies); err != nil {
		return err
	}
	for _, r := range replies {
		notes[at[r.NoteID]].Replies = append(notes[at[r.NoteID]].Replies, r)
	}
	return nil
}

// namesIn fills in who was tagged in each reply.
func (s *Service) namesIn(ctx context.Context, tx pgx.Tx, replies []Reply) error {
	ids := make([]string, len(replies))
	at := make(map[string]int, len(replies))
	for i, r := range replies {
		ids[i], at[r.ID] = r.ID, i
		replies[i].Mentions = []Mention{}
	}
	rows, err := store.New(tx).ReplyMentions(ctx, ids)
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
		replies[at[r.ReplyID]].Mentions = append(replies[at[r.ReplyID]].Mentions, Mention{UserID: r.UserID, Name: names[r.UserID]})
	}
	return nil
}

func replyFromRow(r store.NoteReply) Reply {
	out := Reply{ID: r.ID, NoteID: r.NoteID, Body: r.Body, AuthorID: r.AuthorID, AuthorName: r.AuthorName, CreatedAt: r.CreatedAt,
		Mentions: []Mention{}, Version: r.Version, EditedAt: r.EditedAt}
	if r.EditedBy != nil && r.EditedByName != nil {
		out.EditedBy = &Mention{UserID: *r.EditedBy, Name: *r.EditedByName}
	}
	return out
}

// Replied is a colleague's reply in a conversation a user is in: the start of
// it, for the bell.
type Replied struct {
	ReplyID, NoteID, SubjectType, SubjectID, Excerpt string
	AuthorID, AuthorName                             string // who replied
	OwnNote                                          bool   // under a note the user wrote
	Sensitive                                        bool
	At                                               time.Time
}

// RepliesTo returns others' replies since then that a user has not answered
// yet, newest first, as the user in tx may see them: those they were told of
// (they were in the note's conversation as the reply came: they wrote the
// note, are tagged in it, joined its meeting or replied before) and those
// that tag them.
func (m *Module) RepliesTo(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]Replied, error) {
	rows, err := store.New(tx).RepliesTo(ctx, store.RepliesToParams{UserID: userID, Since: since})
	out := make([]Replied, 0, len(rows))
	for _, r := range rows {
		if r.Answered { // they replied since: they have read it
			continue
		}
		out = append(out, Replied{ReplyID: r.ReplyID, NoteID: r.NoteID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, Excerpt: r.Excerpt,
			AuthorID: r.AuthorID, AuthorName: r.AuthorName, OwnNote: r.OwnNote, Sensitive: r.Sensitive, At: r.CreatedAt})
	}
	return out, err
}

// PlainReply is what was replied under a note that is not sensitive.
type PlainReply struct {
	NoteKind, Body string
	At             time.Time
}

// RecentReplies returns what was replied since a moment under a record's
// notes that are not sensitive (never a call's transcript), newest first (at
// most limit), in the caller's transaction, for the assistant's Catch me up:
// as RecentPlain, but under a note of any age, and one copied from JobAdder.
func (m *Module) RecentReplies(ctx context.Context, tx pgx.Tx, subjectType, subjectID string, since time.Time, limit int32) ([]PlainReply, error) {
	rows, err := store.New(tx).RecentPlainReplies(ctx, store.RecentPlainRepliesParams{SubjectType: subjectType, SubjectID: subjectID, Since: since, MaxRows: limit})
	out := make([]PlainReply, len(rows))
	for i, r := range rows {
		out[i] = PlainReply{NoteKind: r.Kind, Body: r.Body, At: r.CreatedAt}
	}
	return out, err
}
