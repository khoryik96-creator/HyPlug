package app

// The bell's notes that tag the user with @ (1.114.0): the notes module's
// tags, named by the modules that own the records. A record the user can no
// longer see (or deleted) is left out.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notifications"
)

func (a notificationSources) Mentions(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]notifications.Mention, error) {
	rows, err := a.m.Notes.MentionsOf(ctx, tx, userID, since)
	if err != nil || len(rows) == 0 {
		return nil, err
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
			out = append(out, notifications.Mention{NoteID: r.NoteID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, SubjectName: name,
				AuthorName: r.AuthorName, Yourself: r.Yourself, Excerpt: r.Excerpt, Sensitive: r.Sensitive, At: r.At})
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
