package notes

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
)

// Exported is a note, or a reply under one (KindReply), as it goes into a
// copy of a candidate's data.
type Exported struct {
	Kind, Body, AuthorName string
	CreatedAt              time.Time
}

// KindReply is what a reply is called in a copy of a candidate's data.
const KindReply = "reply"

// ForExport returns the notes about a candidate, newest first, each followed
// by its replies, oldest first, as the user in tx may see them, and how many
// sensitive ones they may not see (the database hides those).
func (m *Module) ForExport(ctx context.Context, tx pgx.Tx, candidateID string) ([]Exported, int, error) {
	q := store.New(tx)
	rows, err := q.ListNotes(ctx, store.ListNotesParams{SubjectType: "candidate", SubjectID: candidateID})
	if err != nil {
		return nil, 0, err
	}
	hidden, err := q.HiddenSensitiveNotes(ctx, store.HiddenSensitiveNotesParams{SubjectType: "candidate", SubjectID: candidateID})
	if err != nil {
		return nil, 0, err
	}
	ids := make([]string, len(rows))
	for i, r := range rows {
		ids[i] = r.ID
	}
	replies, err := q.NoteReplies(ctx, ids)
	if err != nil {
		return nil, 0, err
	}
	under := map[string][]Exported{}
	for _, r := range replies {
		under[r.NoteID] = append(under[r.NoteID], Exported{Kind: KindReply, Body: r.Body, AuthorName: r.AuthorName, CreatedAt: r.CreatedAt})
	}
	out := make([]Exported, 0, len(rows)+len(replies))
	for _, r := range rows {
		out = append(append(out, Exported{Kind: r.Kind, Body: r.Body, AuthorName: r.AuthorName, CreatedAt: r.CreatedAt}), under[r.ID]...)
	}
	return out, int(hidden), nil
}
