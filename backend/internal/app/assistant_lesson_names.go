package app

// What Bola learns keeps no names (1.244.0): the candidates, contacts and
// companies the giver may see whose names hold a word of a lesson, from the
// modules that own them, in the caller's transaction (scoped to the user, so
// row-level security leaves out what they may not see), each only with its
// permission.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type assistantNamer struct{ m *Modules }

func (a assistantNamer) NamesWithWords(ctx context.Context, tx pgx.Tx, p authz.Principal, words []string, max int) (people, companies []string, err error) {
	if len(words) == 0 {
		return nil, nil, nil
	}
	if p.Can(api.PermissionCandidatesRead) {
		got, err := a.m.Candidates.NamesWithWords(ctx, tx, words, max)
		if err != nil {
			return nil, nil, err
		}
		people = append(people, got...)
	}
	if p.Can(api.PermissionContactsRead) {
		got, err := a.m.Contacts.NamesWithWords(ctx, tx, words, max)
		if err != nil {
			return nil, nil, err
		}
		people = append(people, got...)
	}
	if p.Can(api.PermissionCompaniesRead) {
		if companies, err = a.m.Companies.NamesWithWords(ctx, tx, words, max); err != nil {
			return nil, nil, err
		}
	}
	return people, companies, nil
}
