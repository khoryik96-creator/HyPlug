package identity

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/identity/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authn"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// MaxSessionAge is the longest a session lasts from its sign-in, however
// often it is renewed: a fresh sign-in each day, so a stolen token cannot be
// kept alive for ever.
const MaxSessionAge = 24 * time.Hour

// RenewWithin is how little of a token's life is left before it is renewed:
// a token still well within its life is not renewed (nothing to gain, and a
// stolen one is not renewed over and over).
const RenewWithin = time.Hour

// Why a renewal was refused (SESSION_NOT_RENEWABLE's details.reason).
const (
	NotRenewedTooEarly    = "too_early"
	NotRenewedSignInAgain = "sign_in_again"
)

func notRenewed(reason, message string) error {
	return apperr.New(api.ErrorCodeSESSIONNOTRENEWABLE, message).WithDetail("reason", reason)
}

// renewedUntil is when a token of a session signed in at signedIn, renewed
// at now, ends: SessionLength from now, but never past MaxSessionAge from
// the sign-in. ok is false when the renewal would not make it last longer
// than its token (expires) already does.
func renewedUntil(signedIn, expires, now time.Time) (time.Time, bool) {
	until := now.Add(SessionLength)
	if limit := signedIn.Add(MaxSessionAge); until.After(limit) {
		until = limit
	}
	return until, until.After(expires)
}

// RenewSession gives the signed-in person's session a new expiry while they
// keep working: the same session, so signing out (or a password change, a
// deactivation) still ends it. Taken only in the token's last RenewWithin,
// at most MaxSessionAge from the sign-in, and only while every sign-in
// check still passes with the person's row held (what Authenticate checked
// may have changed since). Issued by the database's clock, never before
// their sessions were last ended. API keys have no session to renew.
func (m *Module) RenewSession(ctx context.Context, p authz.Principal) (Session, error) {
	sess := p.Session()
	if sess.ID == "" {
		return Session{}, apperr.New(api.ErrorCodeFORBIDDEN, "Only a sign-in can be renewed.")
	}
	if !m.limits.renew.Allow(sess.ID) {
		return Session{}, tooMany()
	}
	signedIn := signedInAt(sess)
	var out Session
	err := database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		u, err := holdUser(ctx, q, p.UserID)
		if database.IsNoRows(err) {
			return signInAgain()
		}
		if err != nil {
			return err
		}
		if err := stillSignedIn(ctx, q, u, sess); err != nil {
			return err
		}
		now, err := databaseSecond(ctx, q)
		if err != nil {
			return err
		}
		cutOffs := []*time.Time{u.TokensValidAfter}
		if sess.Method == authn.MethodMicrosoft {
			cutOffs = append(cutOffs, u.MicrosoftSessionsAfter)
		}
		for _, after := range cutOffs {
			if after != nil && now.Before(*after) {
				now = *after
			}
		}
		if sess.Expires.Sub(now) > RenewWithin {
			return notRenewed(NotRenewedTooEarly, "Your sign-in is renewed in its last hour.")
		}
		until, ok := renewedUntil(signedIn, sess.Expires, now)
		if !ok {
			return notRenewed(NotRenewedSignInAgain, "You have been signed in for a day: sign in again to carry on.")
		}
		token, err := m.verifier.RenewSession(p.TenantID, p.UserID, sess.Method, sess.ID, signedIn, now, until.Sub(now))
		if err != nil {
			return err
		}
		out = Session{Token: token, ExpiresAt: until}
		return audit.Record(ctx, tx, audit.Entry{Action: "user.session_renewed", EntityType: "user", EntityID: p.UserID})
	})
	return out, err
}

// stillSignedIn checks again, on the person's held row, what Authenticate
// checked: they are active, the session was not signed out, it was issued
// after their sessions were last ended, and its way of signing in is still
// allowed.
func stillSignedIn(ctx context.Context, q *store.Queries, u store.UserAuthRow, sess authz.Session) error {
	switch {
	case !u.Active,
		u.TokensValidAfter != nil && sess.Issued.Before(*u.TokensValidAfter), // a password change, a deactivation
		PasswordRefused(u.MicrosoftRequired, u.Role) && sess.Method != authn.MethodMicrosoft,
		sess.Method == authn.MethodMicrosoft && !u.MicrosoftSignIn,
		sess.Method == authn.MethodMicrosoft && u.MicrosoftSessionsAfter != nil && sess.Issued.Before(*u.MicrosoftSessionsAfter):
		return signInAgain()
	}
	revoked, err := q.SessionRevoked(ctx, sess.ID)
	if err == nil && revoked {
		return signInAgain()
	}
	return err
}

func signInAgain() error {
	return apperr.New(api.ErrorCodeUNAUTHENTICATED, "Your sign-in is invalid or has expired. Sign in again.")
}

// signedInAt is when the session was signed in: its token's auth_time, else
// (tokens from before it) its issue time, else (a token that says neither)
// SessionLength before its expiry.
func signedInAt(sess authz.Session) time.Time {
	if sess.SignedIn.IsZero() {
		return sess.Expires.Add(-SessionLength)
	}
	return sess.SignedIn
}

// sessionKeptUntil is how long a signed-out session's record is kept: until
// every token of it has expired, those a renewal racing the sign-out may
// still issue included (never past MaxSessionAge from the sign-in).
func sessionKeptUntil(sess authz.Session) time.Time {
	if limit := signedInAt(sess).Add(MaxSessionAge); limit.After(sess.Expires) {
		return limit
	}
	return sess.Expires
}

// RenewSession handles POST /v1/auth/renew.
func (h *HTTP) RenewSession(ctx context.Context, _ api.RenewSessionRequestObject) (api.RenewSessionResponseObject, error) {
	s, err := h.m.RenewSession(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.RenewSession200JSONResponse{Token: s.Token, ExpiresAt: s.ExpiresAt}, nil
}
