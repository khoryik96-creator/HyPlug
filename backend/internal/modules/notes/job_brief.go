package notes

// The calls tagged Job brief, for the jobs that use them (1.308.0).

import (
	"context"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
)

// WhenNoLongerBrief is told of each call that stops being a job brief, its
// tag taken off or itself deleted, in that transaction (the jobs module: no
// job uses it any more).
func (m *Module) WhenNoLongerBrief(f Deleted) { m.service.unbrief = f }

// JobBriefs returns the calls tagged Job brief on these contacts, and those
// of noteIDs that still are, whichever contact they are on, newest first, in
// the caller's transaction: only what whoever is at work may read.
func (m *Module) JobBriefs(ctx context.Context, tx pgx.Tx, contactIDs, noteIDs []string) ([]Note, error) {
	rows, err := store.New(tx).JobBriefCalls(ctx, store.JobBriefCallsParams{
		ContactIds: append([]string{}, contactIDs...), NoteIds: append([]string{}, noteIDs...),
	})
	if err != nil {
		return nil, err
	}
	out := make([]Note, len(rows))
	for i, r := range rows {
		out[i] = fromRow(r)
	}
	if err := m.service.mentionsOf(ctx, tx, out); err != nil {
		return nil, err
	}
	if err := m.service.attendeesOf(ctx, tx, out); err != nil {
		return nil, err
	}
	slices.SortFunc(out, func(a, b Note) int { return strings.Compare(b.ID, a.ID) })
	return out, nil
}

// noLongerBrief tells it of a call that stops being a job brief.
func (s *Service) noLongerBrief(ctx context.Context, tx pgx.Tx, noteID string) error {
	if s.unbrief == nil {
		return nil
	}
	return s.unbrief(ctx, tx, noteID)
}
