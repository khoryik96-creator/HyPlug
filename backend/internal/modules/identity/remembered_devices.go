package identity

// Remember this device: with the authenticator code, a person can have the
// browser remembered for 30, 60 or 90 days (at most the company's limit), so
// only the password is asked there until then. The browser keeps a random
// token and sends it with its sign-ins; only the token's hash is stored. A
// device stops counting when it expires, when the company's limit has passed
// since it was remembered, and once the person's sessions are ended (a
// password changed or reset, a deactivation). Turning two-step sign-in off,
// or an owner or admin resetting it, forgets them all, as Forget does one. A password
// link never skips the code (nextStep is given no tokens there).

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/identity/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Remember is what the person chose with the code: days to remember the
// browser (0: not this time) and what to call it.
type Remember struct {
	Days  int
	Label string
}

// DeviceToken is a remembered browser's token, given once.
type DeviceToken struct {
	ID, Token string
	ExpiresAt time.Time
}

// RememberedDevice is one of a person's remembered browsers that still counts.
type RememberedDevice struct {
	ID, Label            string
	CreatedAt, ExpiresAt time.Time
	LastUsedAt           *time.Time
}

// MaxDeviceTokens is how many tokens a sign-in may send (contract).
const MaxDeviceTokens = 10

func newDeviceToken() (token string, hash []byte) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err) // crypto/rand does not fail on supported systems
	}
	token = base64.RawURLEncoding.EncodeToString(b)
	return token, hashDeviceToken(token)
}

func hashDeviceToken(token string) []byte {
	h := sha256.Sum256([]byte(token))
	return h[:]
}

// DeviceLabel tidies what the browser calls itself: one line of at most 80
// characters, "A browser" when it says nothing.
func DeviceLabel(s string) string {
	s = strings.Join(strings.FieldsFunc(s, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }), " ")
	if r := []rune(s); len(r) > 80 {
		s = strings.TrimSpace(string(r[:80]))
	}
	if s == "" {
		return "A browser"
	}
	return s
}

// RememberDaysProblem says why days cannot be chosen under the company's
// limit ("" when they can; 0 days is not remembering).
func RememberDaysProblem(days, limit int) string {
	switch {
	case days == 0:
		return ""
	case days != 30 && days != 60 && days != 90:
		return "must be 30, 60 or 90"
	case limit == 0:
		return "your company does not let browsers be remembered"
	case days > limit:
		return fmt.Sprintf("your company lets a browser be remembered for at most %d days", limit)
	}
	return ""
}

// checkRemember is checked before the code is used: a refused choice does not
// spend it.
func checkRemember(ctx context.Context, q *store.Queries, r Remember) error {
	if r.Days == 0 {
		return nil
	}
	limit, err := q.TwoStepRememberMaxDays(ctx)
	if err != nil {
		return err
	}
	if p := RememberDaysProblem(r.Days, int(limit)); p != "" {
		return apperr.Validation(apperr.FieldErrors{{Field: "rememberDays", Message: p}})
	}
	return nil
}

// rememberDevice remembers the browser the code was just entered on (for
// r.Days, already checked).
func rememberDevice(ctx context.Context, tx pgx.Tx, q *store.Queries, userID string, r Remember) (*DeviceToken, error) {
	token, hash := newDeviceToken()
	row, err := q.RememberDevice(ctx, store.RememberDeviceParams{UserID: userID, TokenHash: hash, Label: DeviceLabel(r.Label), Days: int32(r.Days)}) //nolint:gosec // 30, 60 or 90 (checkRemember)
	if err != nil {
		return nil, err
	}
	if err := q.PruneRememberedDevices(ctx, userID); err != nil {
		return nil, err
	}
	if err := audit.Record(ctx, tx, audit.Entry{Action: "user.device_remembered", EntityType: "user", EntityID: userID,
		Changes: map[string]any{"device": row.ID, "days": r.Days}}); err != nil {
		return nil, err
	}
	return &DeviceToken{ID: row.ID, Token: token, ExpiresAt: row.ExpiresAt}, nil
}

// rememberedDevice is the device among tokens that skips the code for the
// person ("" when none does); it is marked used.
func rememberedDevice(ctx context.Context, q *store.Queries, userID string, tokens []string) (string, error) {
	if len(tokens) > MaxDeviceTokens {
		tokens = tokens[:MaxDeviceTokens]
	}
	hashes := make([][]byte, 0, len(tokens))
	for _, t := range tokens {
		if t != "" {
			hashes = append(hashes, hashDeviceToken(t))
		}
	}
	if len(hashes) == 0 {
		return "", nil
	}
	id, err := q.UseRememberedDevice(ctx, store.UseRememberedDeviceParams{UserID: userID, Hashes: hashes})
	if database.IsNoRows(err) {
		return "", nil
	}
	return id, err
}

func rememberedDevices(ctx context.Context, q *store.Queries, userID string) ([]RememberedDevice, error) {
	rows, err := q.RememberedDevices(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := make([]RememberedDevice, len(rows))
	for i, r := range rows {
		out[i] = RememberedDevice{ID: r.ID, Label: r.Label, CreatedAt: r.CreatedAt, ExpiresAt: r.ExpiresAt, LastUsedAt: r.LastUsedAt}
	}
	return out, nil
}

// forgetDevices forgets every browser remembered for the person (two-step
// sign-in turned off or reset).
func forgetDevices(ctx context.Context, tx pgx.Tx, q *store.Queries, userID string) error {
	n, err := q.ForgetRememberedDevices(ctx, userID)
	if err != nil || n == 0 {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "user.remembered_devices_forgotten", EntityType: "user", EntityID: userID, Changes: map[string]any{"count": n}})
}

// ForgetMyDevices forgets every browser remembered for the signed-in person.
func (m *Module) ForgetMyDevices(ctx context.Context, p authz.Principal) error {
	return database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		return forgetDevices(ctx, tx, store.New(tx), p.UserID)
	})
}

// ForgetMyDevice forgets one browser remembered for the signed-in person.
func (m *Module) ForgetMyDevice(ctx context.Context, p authz.Principal, id string) error {
	return database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		n, err := store.New(tx).ForgetRememberedDevice(ctx, store.ForgetRememberedDeviceParams{UserID: p.UserID, ID: id})
		if err != nil {
			return err
		}
		if n == 0 {
			return apperr.NotFound("remembered browser")
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "user.remembered_device_forgotten", EntityType: "user", EntityID: p.UserID, Changes: map[string]any{"device": id}})
	})
}

// SetTwoStepRemember sets the longest anyone at the company may have a
// browser remembered (0: never, and those remembered are forgotten). A lower
// limit shortens the browsers remembered already, for good: a higher one
// later does not bring them back.
func (m *Module) SetTwoStepRemember(ctx context.Context, p authz.Principal, maxDays int) error {
	if maxDays != 0 && RememberDaysProblem(maxDays, 90) != "" {
		return apperr.Validation(apperr.FieldErrors{{Field: "maxDays", Message: "must be 0, 30, 60 or 90"}})
	}
	return database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		n, err := q.SetTwoStepRememberMaxDays(ctx, int16(maxDays)) //nolint:gosec // 0, 30, 60 or 90 (checked above)
		if err != nil || n == 0 {
			return err
		}
		// Everyone's row next (as in SetTwoStepRequired): a sign-in under way
		// holds the person's row from before it reads the limit until it has
		// remembered the browser, so it finishes first and its device is
		// shortened or forgotten below; one that starts now waits, and reads
		// the new limit.
		if err := q.HoldTeam(ctx); err != nil {
			return err
		}
		if maxDays == 0 {
			err = q.ForgetCompanyRememberedDevices(ctx)
		} else if err = q.ShortenRememberedDevices(ctx, int32(maxDays)); err == nil { //nolint:gosec // 30, 60 or 90
			err = q.DropEndedRememberedDevices(ctx)
		}
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "agency.two_step_remember_days", EntityType: "tenant", EntityID: p.TenantID, Changes: map[string]any{"maxDays": maxDays}})
	})
}
