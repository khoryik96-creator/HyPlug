package app

// The bell's notes that tag the user with @ (1.114.0), the client meetings
// and internal interviews a colleague listed them on (1.296.0) and the
// replies in their notes' conversations (1.305.0): the notes module's, named
// by the modules that own the records. A record the user can no longer see
// (or deleted) is left out.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notifications"
)

func (a notificationSources) Mentions(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]notifications.Mention, error) {
	tags, err := a.m.Notes.MentionsOf(ctx, tx, userID, since)
	if err != nil {
		return nil, err
	}
	joined, err := a.m.Notes.JoinedSince(ctx, tx, userID, since)
	if err != nil {
		return nil, err
	}
	return a.named(ctx, tx, append(tags, joined...))
}

func (a notificationSources) Replies(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]notifications.Reply, error) {
	rows, err := a.m.Notes.RepliesTo(ctx, tx, userID, since)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	ids := map[string][]string{}
	for _, r := range rows {
		ids[r.SubjectType] = append(ids[r.SubjectType], r.SubjectID)
	}
	names, err := a.recordNames(ctx, tx, ids)
	out := make([]notifications.Reply, 0, len(rows))
	for _, r := range rows {
		if name, ok := names[r.SubjectType][r.SubjectID]; ok {
			out = append(out, notifications.Reply{ReplyID: r.ReplyID, NoteID: r.NoteID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, SubjectName: name,
				AuthorID: r.AuthorID, AuthorName: r.AuthorName, Excerpt: r.Excerpt, OwnNote: r.OwnNote, Sensitive: r.Sensitive, At: r.At})
		}
	}
	return out, err
}

// named names the record of each note, as the user in tx may see it.
func (a notificationSources) named(ctx context.Context, tx pgx.Tx, rows []notes.Mentioned) ([]notifications.Mention, error) {
	if len(rows) == 0 {
		return nil, nil
	}
	ids := map[string][]string{}
	for _, r := range rows {
		ids[r.SubjectType] = append(ids[r.SubjectType], r.SubjectID)
	}
	names, err := a.recordNames(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	out := make([]notifications.Mention, 0, len(rows))
	for _, r := range rows {
		if name, ok := names[r.SubjectType][r.SubjectID]; ok {
			m := notifications.Mention{NoteID: r.NoteID, ReplyID: r.ReplyID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, SubjectName: name,
				AuthorName: r.AuthorName, Yourself: r.Yourself, Excerpt: r.Excerpt, Sensitive: r.Sensitive, At: r.At}
			if r.Joined {
				m.JoinedKind = r.Kind
			}
			out = append(out, m)
		}
	}
	return out, nil
}

// recordNames names records by kind (candidate, contact, company, job) and
// id, as the user in tx may see them.
func (a notificationSources) recordNames(ctx context.Context, tx pgx.Tx, ids map[string][]string) (map[string]map[string]string, error) {
	out := map[string]map[string]string{"candidate": {}, "contact": {}, "company": {}, "job": {}}
	if len(ids["candidate"]) > 0 {
		found, err := a.m.Candidates.Briefs(ctx, tx, ids["candidate"])
		if err != nil {
			return nil, err
		}
		for id, b := range found {
			out["candidate"][id] = b.Name
		}
	}
	if len(ids["contact"]) > 0 {
		found, err := a.m.Contacts.Briefs(ctx, tx, ids["contact"])
		if err != nil {
			return nil, err
		}
		for id, b := range found {
			out["contact"][id] = b.Name
		}
	}
	if len(ids["company"]) > 0 {
		found, err := a.m.Companies.Names(ctx, tx, ids["company"])
		if err != nil {
			return nil, err
		}
		out["company"] = found
	}
	if len(ids["job"]) > 0 {
		found, err := a.m.Jobs.Briefs(ctx, tx, ids["job"])
		if err != nil {
			return nil, err
		}
		for id, b := range found {
			out["job"][id] = b.Title
		}
	}
	return out, nil
}
