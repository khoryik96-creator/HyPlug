package contacts

// Who a contact belongs to: the person who added it, until it is given to
// someone else. The owner filters lists; it never limits who sees a contact.

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ownerFor is who a contact added by p belongs to: p, if p is a person (not
// an API key or the system).
func ownerFor(p authz.Principal) *string {
	if !strings.HasPrefix(p.UserID, "usr_") {
		return nil
	}
	id := p.UserID
	return &id
}

// ownerNames gives the names of these owners (those still known).
func (s *Service) ownerNames(ctx context.Context, tx pgx.Tx, owners []*string) (map[string]string, error) {
	var ids []string
	for _, o := range owners {
		if o != nil {
			ids = append(ids, *o)
		}
	}
	if len(ids) == 0 || s.users == nil {
		return map[string]string{}, nil
	}
	return s.users.UserNames(ctx, tx, ids)
}

// withOwnerName names the contact's owner (nil without one, or for a user
// who is gone).
func (s *Service) withOwnerName(ctx context.Context, tx pgx.Tx, c *Contact) error {
	names, err := s.ownerNames(ctx, tx, []*string{c.OwnerID})
	if err != nil || c.OwnerID == nil {
		return err
	}
	if n, ok := names[*c.OwnerID]; ok {
		c.OwnerName = &n
	}
	return nil
}

// SetOwner gives a contact to an active user of the company, or to nobody.
// Whoever may edit the contact may; who sees it does not change.
func (s *Service) SetOwner(ctx context.Context, p authz.Principal, id string, owner *string) (Contact, error) {
	var out Contact
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := getRow(ctx, q, id)
		if err != nil {
			return err
		}
		if owner != nil {
			active, err := s.users.ActiveUsers(ctx, tx, []string{*owner})
			if err != nil {
				return err
			}
			if _, ok := active[*owner]; !ok {
				var errs apperr.FieldErrors
				errs.Add("ownerId", "is not an active user of your company")
				return errs.Err()
			}
		}
		if sameOwner(row.OwnerID, owner) {
			out, err = s.withCompanyName(ctx, tx, fromRow(row))
			return err
		}
		updated, err := q.SetContactOwner(ctx, store.SetContactOwnerParams{ID: id, OwnerID: owner})
		if err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, audit.Entry{
			Action: "contact.owner_changed", EntityType: "contact", EntityID: id,
			Changes: map[string]any{"ownerId": map[string]any{"from": row.OwnerID, "to": owner}},
		}); err != nil {
			return err
		}
		out, err = s.withCompanyName(ctx, tx, fromRow(updated))
		return err
	})
	return out, err
}

func sameOwner(a, b *string) bool { return (a == nil) == (b == nil) && (a == nil || *a == *b) }
