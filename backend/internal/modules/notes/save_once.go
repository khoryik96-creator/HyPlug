package notes

// A call saved once, however often it is sent (1.253.18): its form names the
// call (Draft.SaveKey), so a save sent again because its answer never came,
// or the page was reloaded meanwhile, is answered with the note kept the
// first time. One sent again with something changed since is refused, so
// neither a second call nor a lost change goes unseen.

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/saveonce"
)

// printOf says what a call was sent with, to tell a change since ("" for one
// with no save key). also is what is kept beside its note.
func printOf(d Draft, also ...string) string {
	if d.SaveKey == "" {
		return ""
	}
	if d.JobBrief { // said only then: what was sent before 1.308.0 prints as it did
		also = append(slices.Clone(also), "job brief")
	}
	return saveonce.Print(d.SubjectType, d.SubjectID, d.Kind, d.Body, d.Sensitive, d.Mentions, d.Reminders, d.Attendees, d.Outcome, also)
}

// savedAlready is the note this person kept under the draft's save key, nil
// when there is none yet; another try at the same moment waits for this one.
func (s *Service) savedAlready(ctx context.Context, tx pgx.Tx, d Draft) (*Note, error) {
	if d.SaveKey == "" {
		return nil, nil //nolint:nilnil // not named: saved as it always was
	}
	q := store.New(tx)
	if err := q.TakeNoteSaveKey(ctx, d.SaveKey); err != nil {
		return nil, err
	}
	row, err := q.NoteSavedUnder(ctx, d.SaveKey)
	if database.IsNoRows(err) {
		return nil, nil //nolint:nilnil // the first try
	}
	if err != nil {
		return nil, err
	}
	if deref(row.SavePrint) != d.savePrint {
		return nil, saveonce.Changed()
	}
	one := []Note{fromRow(row)}
	for _, fill := range []func(context.Context, pgx.Tx, []Note) error{s.mentionsOf, s.attendeesOf, s.filesOf, s.repliesOf} {
		if err := fill(ctx, tx, one); err != nil {
			return nil, err
		}
	}
	return &one[0], nil
}
