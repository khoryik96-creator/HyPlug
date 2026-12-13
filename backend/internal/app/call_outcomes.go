package app

// The outcome model learns from calls saved with an outcome (1.195.0): only
// those with records that are not in the Bin (the candidates and contacts
// modules see none of those) and with candidates who did not withdraw
// consent (the privacy module).

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func learnFromCalls(m *Modules) {
	m.Notes.LearnFrom(func(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) (map[string]bool, error) {
		out := map[string]bool{}
		switch subjectType {
		case "candidate":
			seen, err := m.Candidates.Briefs(ctx, tx, ids) // a binned candidate is not seen
			if err != nil {
				return nil, err
			}
			withdrawn, err := m.Privacy.WithdrawnAmong(ctx, tx, ids)
			if err != nil {
				return nil, err
			}
			for id := range seen {
				out[id] = !withdrawn[id]
			}
		case "contact":
			seen, err := m.Contacts.Briefs(ctx, tx, ids) // a binned contact is not seen
			if err != nil {
				return nil, err
			}
			for id := range seen {
				out[id] = true
			}
		}
		return out, nil
	})
}
