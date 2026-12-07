package identity

// The steps of a sign-in after a right password: the code (or a recovery
// code), or adding the app when the company requires it, optionally
// remembering the browser (remembered_devices.go).

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/identity/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authn"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// withChallenge runs fn for the person a challenge names, in their company,
// once the attempt is allowed: their row held, while they are active and
// their sessions were not ended since the challenge (their password was
// changed or reset meanwhile, say).
func (m *Module) withChallenge(ctx context.Context, clientAddr, token string, setup bool, fn func(tx pgx.Tx, q *store.Queries, u store.UserAuthRow) error) error {
	c, err := ReadChallenge(m.twoStep.challenge, token, m.now())
	if err != nil || c.Setup != setup {
		return signInExpired()
	}
	if !m.limits.twoStep.Allow(clientAddr) || !m.limits.twoStepUser.Allow(c.UserID) {
		return tooMany()
	}
	return database.InTx(ctx, m.pool, authz.System(c.TenantID), func(tx pgx.Tx) error {
		q := store.New(tx)
		u, err := holdUser(ctx, q, c.UserID)
		if database.IsNoRows(err) || (err == nil && (!u.Active || unixOrZero(u.TokensValidAfter) != c.ValidAfter)) {
			return signInExpired()
		}
		if err != nil {
			return err
		}
		if setup { // a password alone never replaces an app already on
			if ts, err := q.GetTwoStep(ctx, u.ID); err == nil && ts.EnabledAt != nil {
				return signInExpired()
			} else if err != nil && !database.IsNoRows(err) {
				return err
			}
		}
		return fn(tx, q, u)
	})
}

// signedIn records a password sign-in and mints its session (never before
// the user's sessions were last ended; refused once the company requires
// Microsoft, unless they are an owner).
func (m *Module) signedIn(ctx context.Context, tx pgx.Tx, q *store.Queries, u store.UserAuthRow, how string) (Session, error) {
	if PasswordRefused(u.MicrosoftRequired, u.Role) {
		return Session{}, microsoftRequired()
	}
	if err := q.SignedIn(ctx, u.ID); err != nil {
		return Session{}, err
	}
	if err := audit.Record(ctx, tx, audit.Entry{Action: "user.signed_in", EntityType: "user", EntityID: u.ID, Changes: map[string]any{"twoStep": how}}); err != nil {
		return Session{}, err
	}
	now, err := databaseSecond(ctx, q)
	if err != nil {
		return Session{}, err
	}
	if u.TokensValidAfter != nil && now.Before(*u.TokensValidAfter) {
		now = *u.TokensValidAfter
	}
	return m.session(u.TenantID, u.ID, authn.MethodPassword, now)
}

// SignInTwoStep finishes a sign-in with the app's code or a recovery code.
// With remember.Days, the browser is remembered too (Session.RememberedDevice).
func (m *Module) SignInTwoStep(ctx context.Context, clientAddr, challenge, code string, remember Remember) (Session, error) {
	var out Session
	var guessed *store.UserAuthRow // the code was wrong: recorded once the attempt is over
	err := m.withChallenge(ctx, clientAddr, challenge, false, func(tx pgx.Tx, q *store.Queries, u store.UserAuthRow) error {
		if err := checkRemember(ctx, q, remember); err != nil {
			return err
		}
		how, err := m.checkCode(ctx, q, u.TenantID, u.ID, code, true)
		if isSignInFailed(err) {
			guessed = &u
		}
		if err != nil {
			return err
		}
		if out, err = m.signedIn(ctx, tx, q, u, how); err != nil {
			return err
		}
		if remember.Days > 0 {
			out.RememberedDevice, err = rememberDevice(ctx, tx, q, u.ID, remember)
		}
		return err
	})
	if guessed != nil && isSignInFailed(err) {
		m.recordFailedSignIn(ctx, guessed.TenantID, guessed.ID, ActionTwoStepFailed, clientAddr)
	}
	return out, err
}

// StartTwoStepAtSignIn adds an app while signing in (the company requires it).
func (m *Module) StartTwoStepAtSignIn(ctx context.Context, clientAddr, challenge string) (TwoStepSetup, error) {
	var out TwoStepSetup
	err := m.withChallenge(ctx, clientAddr, challenge, true, func(_ pgx.Tx, q *store.Queries, u store.UserAuthRow) error {
		var err error
		out, err = m.newSetup(ctx, q, u.TenantID, u.ID, u.Email)
		return err
	})
	return out, err
}

// ConfirmTwoStepAtSignIn turns two-step sign-in on with the app's first code
// and signs the person in (remembering the browser with remember.Days).
func (m *Module) ConfirmTwoStepAtSignIn(ctx context.Context, clientAddr, challenge, code string, remember Remember) (Session, []string, error) {
	var out Session
	var codes []string
	err := m.withChallenge(ctx, clientAddr, challenge, true, func(tx pgx.Tx, q *store.Queries, u store.UserAuthRow) error {
		err := checkRemember(ctx, q, remember)
		if err != nil {
			return err
		}
		if codes, err = m.enable(ctx, tx, q, u.TenantID, u.ID, code); err != nil {
			return err
		}
		if out, err = m.signedIn(ctx, tx, q, u, "app"); err != nil {
			return err
		}
		if remember.Days > 0 {
			out.RememberedDevice, err = rememberDevice(ctx, tx, q, u.ID, remember)
		}
		return err
	})
	return out, codes, err
}
