package identity

// Each person's own phone number (Settings > Your account): clients see it
// on the shortlist links the person sends, to call them.

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/identity/internal/store"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

const maxPhone = 40

// NormalizePhone tidies a phone number: spaces trimmed and runs of them made
// one; blank is nil. It must have 6 to 15 digits and only digits, spaces, +,
// -, ( and ).
func NormalizePhone(in *string) (*string, apperr.FieldErrors) {
	var errs apperr.FieldErrors
	if in == nil {
		return nil, nil
	}
	phone := strings.Join(strings.Fields(*in), " ")
	if phone == "" {
		return nil, nil
	}
	digits := 0
	for _, r := range phone {
		switch {
		case r >= '0' && r <= '9':
			digits++
		case !strings.ContainsRune("+-() ", r):
			errs.Add("phone", "use digits, spaces, +, -, ( and ) only")
			return nil, errs
		}
	}
	if digits < 6 || digits > 15 || len(phone) > maxPhone {
		errs.Add("phone", "is not a phone number: give it with the country code, e.g. +60 12 345 6789")
		return nil, errs
	}
	return &phone, nil
}

// Phone returns the signed-in person's phone number (nil: none, also for
// an API key, which is no person).
func (m *Module) Phone(ctx context.Context, p authz.Principal) (*string, error) {
	var out *string
	err := database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = store.New(tx).MyPhone(ctx)
		if database.IsNoRows(err) {
			return nil
		}
		return err
	})
	return out, err
}

// SetPhone changes the signed-in person's phone number (nil removes it).
func (m *Module) SetPhone(ctx context.Context, p authz.Principal, in *string) (*string, error) {
	phone, errs := NormalizePhone(in)
	if err := errs.Err(); err != nil {
		return nil, err
	}
	var out *string
	err := database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		was, err := q.MyPhone(ctx)
		if database.IsNoRows(err) { // an API key: no person to reach
			var errs apperr.FieldErrors
			errs.Add("phone", "an API key has no phone of its own")
			return errs.Err()
		}
		if err != nil {
			return err
		}
		if out, err = q.SetMyPhone(ctx, phone); err != nil || equalText(was, out) {
			return err
		}
		change := "changed" // never the number itself
		switch {
		case was == nil:
			change = "added"
		case out == nil:
			change = "removed"
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "user.phone_changed", EntityType: "user", EntityID: p.UserID, Changes: map[string]any{"phone": change}})
	})
	return out, err
}

func equalText(a, b *string) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}

// GetMyPhone handles GET /v1/me/phone.
func (h *HTTP) GetMyPhone(ctx context.Context, _ api.GetMyPhoneRequestObject) (api.GetMyPhoneResponseObject, error) {
	phone, err := h.m.Phone(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.GetMyPhone200JSONResponse{Phone: c.OrNull(phone)}, nil
}

// PutMyPhone handles PUT /v1/me/phone.
func (h *HTTP) PutMyPhone(ctx context.Context, r api.PutMyPhoneRequestObject) (api.PutMyPhoneResponseObject, error) {
	var in *string
	if v, err := r.Body.Phone.Get(); err == nil {
		in = &v
	}
	phone, err := h.m.SetPhone(ctx, authz.MustFromContext(ctx), in)
	if err != nil {
		return nil, err
	}
	return api.PutMyPhone200JSONResponse{Phone: c.OrNull(phone)}, nil
}
