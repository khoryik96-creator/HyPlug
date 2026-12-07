package identity

// Two-step sign-in: after the password, a code from an authenticator app (or
// a single-use recovery code). The app's secret is sealed with a key derived
// from the sign-in secret; a code is accepted once. An owner can require it
// of everyone: those without it set it up at their next sign-in, before they
// get a session. A password reset link never skips it.

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/identity/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// UseTwoStepKey derives the keys that seal authenticator secrets and sign
// challenges from the sign-in secret (HP_AUTH_JWT_SECRET). Changing that
// secret signs everyone out and means setting the app up again.
func (m *Module) UseTwoStepKey(secret []byte) {
	seal := sha256.Sum256(append([]byte("hiringplug two-step seal v1:"), secret...))
	challenge := sha256.Sum256(append([]byte("hiringplug two-step challenge v1:"), secret...))
	m.twoStep = twoStepKeys{seal: seal[:], challenge: challenge[:]}
}

type twoStepKeys struct{ seal, challenge []byte }

// TwoStepStatus is a person's two-step sign-in.
type TwoStepStatus struct {
	Enabled           bool
	EnabledAt         *time.Time
	RecoveryCodesLeft int
	Required          bool // of everyone
	RequiredForAdmins bool // of owners and admins
	RequiredOfYou     bool // of this person (TwoStepNeeded)
	// RememberMaxDays is the longest the company lets a browser be
	// remembered after the code (0: never); Devices are those remembered for
	// the person that still count.
	RememberMaxDays int
	Devices         []RememberedDevice
}

// TwoStepSetup is an authenticator secret being added.
type TwoStepSetup struct{ Secret, URI string }

var errTwoStepOff = errors.New("two-step sign-in is not configured")

func (m *Module) aead() (cipher.AEAD, error) {
	if len(m.twoStep.seal) == 0 {
		return nil, errTwoStepOff
	}
	block, err := aes.NewCipher(m.twoStep.seal)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

func (m *Module) sealSecret(tenantID, userID, secret string) (string, error) {
	g, err := m.aead()
	if err != nil {
		return "", err
	}
	nonce := make([]byte, g.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(g.Seal(nonce, nonce, []byte(secret), []byte("two-step:"+tenantID+":"+userID))), nil
}

func (m *Module) openSecret(tenantID, userID string, sealed *string) (string, error) {
	g, err := m.aead()
	if err != nil {
		return "", err
	}
	if sealed == nil {
		return "", errors.New("no authenticator secret")
	}
	raw, err := base64.RawURLEncoding.DecodeString(*sealed)
	if err != nil || len(raw) < g.NonceSize() {
		return "", errors.New("authenticator secret unreadable")
	}
	plain, err := g.Open(nil, raw[:g.NonceSize()], raw[g.NonceSize():], []byte("two-step:"+tenantID+":"+userID))
	return string(plain), err
}

func signInExpired() error {
	return apperr.New(api.ErrorCodeSIGNINFAILED, "The sign-in has expired. Sign in again.")
}

func wrongCode() error {
	return apperr.New(api.ErrorCodeSIGNINFAILED, "The code is wrong, or was used already.")
}

// nextStep is what follows a right password: a session, or a challenge for
// the code (or to set the app up first, when the company requires it). One of
// devices (tokens of browsers remembered after a code) skips the code when it
// still counts for u: device is then its id.
func (m *Module) nextStep(ctx context.Context, q *store.Queries, u store.UserAuthRow, devices []string) (next *apperr.Error, device string, err error) {
	ts, err := q.GetTwoStep(ctx, u.ID)
	if err != nil && !database.IsNoRows(err) {
		return nil, "", err
	}
	if err == nil && ts.EnabledAt != nil {
		if device, err = rememberedDevice(ctx, q, u.ID, devices); err != nil || device != "" {
			return nil, device, err
		}
		next, err = m.challengeError(ctx, q, api.ErrorCodeTWOSTEPREQUIRED, "Enter the code from your authenticator app.", u, false)
		return next, "", err
	}
	required, err := q.TwoStepRequired(ctx)
	if err != nil || !TwoStepNeeded(required.TwoStepRequired, required.TwoStepRequiredAdmins, u.Role) {
		return nil, "", err
	}
	next, err = m.challengeError(ctx, q, api.ErrorCodeTWOSTEPSETUPREQUIRED, "Your company requires two-step sign-in: add an authenticator app.", u, true)
	return next, "", err
}

// challengeError is a challenge for u's code. It holds when u's sessions
// were last ended: a password changed or reset, or a deactivation, since
// ends it (withChallenge). It says the longest the browser may be
// remembered then (rememberMaxDays).
func (m *Module) challengeError(ctx context.Context, q *store.Queries, code api.ErrorCode, message string, u store.UserAuthRow, setup bool) (*apperr.Error, error) {
	if len(m.twoStep.challenge) == 0 {
		return nil, errTwoStepOff
	}
	limit, err := q.TwoStepRememberMaxDays(ctx)
	if err != nil {
		return nil, err
	}
	token := SignChallenge(m.twoStep.challenge, Challenge{TenantID: u.TenantID, UserID: u.ID, Setup: setup,
		ValidAfter: unixOrZero(u.TokensValidAfter), Expires: m.now().Add(challengeLife).Unix()})
	return apperr.New(code, message).WithDetail("challenge", token).WithDetail("rememberMaxDays", int(limit)), nil
}

func unixOrZero(t *time.Time) int64 {
	if t == nil {
		return 0
	}
	return t.Unix()
}

// checkCode accepts an app code (once, near its time) or, if allowRecovery,
// an unused recovery code; how says which.
func (m *Module) checkCode(ctx context.Context, q *store.Queries, tenantID, userID, code string, allowRecovery bool) (how string, err error) {
	if allowRecovery && LooksLikeRecoveryCode(code) {
		n, err := q.UseRecoveryCode(ctx, store.UseRecoveryCodeParams{UserID: userID, Hash: HashRecoveryCode(code)})
		if err != nil || n == 0 {
			return "", firstErr(err, wrongCode())
		}
		return "recovery_code", nil
	}
	ts, err := q.GetTwoStep(ctx, userID)
	if database.IsNoRows(err) || (err == nil && ts.EnabledAt == nil) {
		return "", wrongCode()
	}
	if err != nil {
		return "", err
	}
	secret, err := m.openSecret(tenantID, userID, ts.SecretSealed)
	if err != nil {
		return "", err
	}
	step, ok := CheckTOTP(secret, code, m.now(), ts.LastStep)
	if !ok {
		return "", wrongCode()
	}
	if n, err := q.UseTwoStepStep(ctx, store.UseTwoStepStepParams{UserID: userID, Step: step}); err != nil || n == 0 {
		return "", firstErr(err, wrongCode()) // used at the same moment by another sign-in
	}
	return "app", nil
}

// newSetup makes a new secret for the person, kept pending until a code
// confirms it.
func (m *Module) newSetup(ctx context.Context, q *store.Queries, tenantID, userID, email string) (TwoStepSetup, error) {
	secret := NewTOTPSecret()
	sealed, err := m.sealSecret(tenantID, userID, secret)
	if err != nil {
		return TwoStepSetup{}, err
	}
	if err := q.SetTwoStepPending(ctx, store.SetTwoStepPendingParams{UserID: userID, PendingSealed: &sealed}); err != nil {
		return TwoStepSetup{}, err
	}
	t, err := q.GetTenant(ctx, tenantID)
	if err != nil {
		return TwoStepSetup{}, err
	}
	return TwoStepSetup{Secret: secret, URI: TOTPURI(secret, t.Name, email)}, nil
}

// enable confirms the pending secret with its first code and makes new
// recovery codes.
func (m *Module) enable(ctx context.Context, tx pgx.Tx, q *store.Queries, tenantID, userID, code string) ([]string, error) {
	ts, err := q.GetTwoStep(ctx, userID)
	if database.IsNoRows(err) || (err == nil && ts.PendingSealed == nil) {
		return nil, apperr.Validation(apperr.FieldErrors{{Field: "code", Message: "start adding the app again"}})
	}
	if err != nil {
		return nil, err
	}
	secret, err := m.openSecret(tenantID, userID, ts.PendingSealed)
	if err != nil {
		return nil, err
	}
	step, ok := CheckTOTP(secret, code, m.now(), 0)
	if !ok {
		return nil, apperr.Validation(apperr.FieldErrors{{Field: "code", Message: "is not the code the app shows now"}})
	}
	codes, hashes := NewRecoveryCodes()
	if _, err := q.EnableTwoStep(ctx, store.EnableTwoStepParams{UserID: userID, LastStep: step, RecoveryHashes: hashes}); err != nil {
		return nil, err
	}
	return codes, audit.Record(ctx, tx, audit.Entry{Action: "user.two_step_enabled", EntityType: "user", EntityID: userID})
}

// MyTwoStep is the signed-in person's two-step sign-in.
func (m *Module) MyTwoStep(ctx context.Context, p authz.Principal) (TwoStepStatus, error) {
	var out TwoStepStatus
	err := database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = twoStepStatus(ctx, store.New(tx), p.UserID, string(p.Role))
		return err
	})
	return out, err
}

func twoStepStatus(ctx context.Context, q *store.Queries, userID, role string) (TwoStepStatus, error) {
	var out TwoStepStatus
	required, err := q.TwoStepRequired(ctx)
	if err != nil {
		return out, err
	}
	out.Required, out.RequiredForAdmins = required.TwoStepRequired, required.TwoStepRequiredAdmins
	out.RequiredOfYou = TwoStepNeeded(out.Required, out.RequiredForAdmins, role)
	limit, err := q.TwoStepRememberMaxDays(ctx)
	if err != nil {
		return out, err
	}
	out.RememberMaxDays = int(limit)
	if out.Devices, err = rememberedDevices(ctx, q, userID); err != nil {
		return out, err
	}
	ts, err := q.GetTwoStep(ctx, userID)
	if database.IsNoRows(err) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	out.Enabled, out.EnabledAt, out.RecoveryCodesLeft = ts.EnabledAt != nil, ts.EnabledAt, len(ts.RecoveryHashes)
	return out, nil
}

// StartMyTwoStep starts adding an app (an app added before keeps working
// until the new one is confirmed).
func (m *Module) StartMyTwoStep(ctx context.Context, p authz.Principal) (TwoStepSetup, error) {
	var out TwoStepSetup
	err := database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = m.newSetup(ctx, store.New(tx), p.TenantID, p.UserID, p.Email)
		return err
	})
	return out, err
}

// ConfirmMyTwoStep turns two-step sign-in on (or moves it to a new app).
func (m *Module) ConfirmMyTwoStep(ctx context.Context, p authz.Principal, code string) ([]string, error) {
	if !m.limits.twoStepUser.Allow(p.UserID) {
		return nil, tooMany()
	}
	var codes []string
	err := database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		var err error
		codes, err = m.enable(ctx, tx, store.New(tx), p.TenantID, p.UserID, code)
		return err
	})
	return codes, err
}

// NewRecoveryCodes replaces the recovery codes, with a code from the app.
func (m *Module) NewRecoveryCodes(ctx context.Context, p authz.Principal, code string) ([]string, error) {
	if !m.limits.twoStepUser.Allow(p.UserID) {
		return nil, tooMany()
	}
	var codes []string
	err := database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if _, err := m.checkCode(ctx, q, p.TenantID, p.UserID, code, false); err != nil {
			return apperr.Validation(apperr.FieldErrors{{Field: "code", Message: "is not the code the app shows now"}})
		}
		var hashes []string
		codes, hashes = NewRecoveryCodes()
		if err := q.SetRecoveryCodes(ctx, store.SetRecoveryCodesParams{UserID: p.UserID, RecoveryHashes: hashes}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "user.two_step_recovery_codes", EntityType: "user", EntityID: p.UserID})
	})
	return codes, err
}

// DisableMyTwoStep turns it off with the password (or, for someone who signs
// in with Microsoft and has none, the app's code), unless the company
// requires it.
func (m *Module) DisableMyTwoStep(ctx context.Context, p authz.Principal, password, code *string) (TwoStepStatus, error) {
	if !m.limits.change.Allow(p.UserID) {
		return TwoStepStatus{}, tooMany()
	}
	var out TwoStepStatus
	err := database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		u, err := q.UserAuth(ctx, p.UserID)
		if err != nil {
			return err
		}
		if err := m.provePerson(ctx, q, u, password, code); err != nil {
			return err
		}
		if required, err := q.TwoStepRequired(ctx); err != nil || TwoStepNeeded(required.TwoStepRequired, required.TwoStepRequiredAdmins, u.Role) {
			return firstErr(err, teamProblem("Your company requires two-step sign-in; only an owner can stop requiring it."))
		}
		if _, err := q.DisableTwoStep(ctx, p.UserID); err != nil {
			return err
		}
		if err := forgetDevices(ctx, tx, q, p.UserID); err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "user.two_step_disabled", EntityType: "user", EntityID: p.UserID}); err != nil {
			return err
		}
		out, err = twoStepStatus(ctx, q, p.UserID, u.Role)
		return err
	})
	return out, err
}

// ResetTwoStep removes someone's app (a lost phone) and signs them out; only
// owners reset owners, and nobody someone whose role is above their own.
func (m *Module) ResetTwoStep(ctx context.Context, p authz.Principal, userID string) error {
	return database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		// Held first: the end below is cut off once it is theirs (an
		// UPDATE that waited for the row would be cut off before it waited).
		u, err := holdUser(ctx, q, userID)
		if database.IsNoRows(err) {
			return apperr.NotFound("team member")
		}
		if err != nil {
			return err
		}
		switch {
		case u.Role == string(api.RoleOwner) && p.Role != api.RoleOwner:
			return teamProblem("Only an owner can reset an owner's two-step sign-in.")
		case RoleRank(u.Role) > RoleRank(string(p.Role)): // whoever signs in next as them would skip it
			return teamProblem("Only an admin or owner can reset an admin's two-step sign-in.")
		}
		if _, err := q.DisableTwoStep(ctx, userID); err != nil {
			return err
		}
		if err := forgetDevices(ctx, tx, q, userID); err != nil {
			return err
		}
		if err := q.EndUserSessions(ctx, userID); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "user.two_step_reset", EntityType: "user", EntityID: userID})
	})
}

// SetTwoStepRequired requires two-step sign-in of everyone, or of the
// owners and admins (admins nil: unchanged), signing out those it now
// applies to who have not set it up; or stops requiring it. Requiring it
// needs the owner to have it first. Saved as it was, it does nothing: those
// who signed in with Microsoft since (no code) stay signed in. It returns
// whether it is required of owners and admins now.
func (m *Module) SetTwoStepRequired(ctx context.Context, p authz.Principal, everyone bool, admins *bool) (bool, error) {
	var forAdmins bool
	err := database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		before, err := q.TwoStepRequired(ctx)
		if err != nil {
			return err
		}
		forAdmins = before.TwoStepRequiredAdmins
		if admins != nil {
			forAdmins = *admins
		}
		if newly := (everyone && !before.TwoStepRequired) || (forAdmins && !before.TwoStepRequiredAdmins); newly {
			mine, err := twoStepStatus(ctx, q, p.UserID, string(p.Role))
			if err != nil {
				return err
			}
			if !mine.Enabled {
				return apperr.New(api.ErrorCodeTWOSTEPNOTENABLED, "Set up two-step sign-in for yourself first (Your account).")
			}
		}
		changedAll, err := q.SetTwoStepRequired(ctx, everyone)
		if err != nil {
			return err
		}
		changedAdmins, err := q.SetTwoStepRequiredForAdmins(ctx, forAdmins)
		if err != nil || changedAll+changedAdmins == 0 {
			return err
		}
		if (everyone && changedAll > 0) || (forAdmins && changedAdmins > 0) {
			if err := q.HoldTeam(ctx); err != nil { // everyone's row first (as in ResetTwoStep)
				return err
			}
			// Only those it now applies to: required of everyone already, the
			// rest were signed out then (and Microsoft sign-ins since stay).
			newlyEveryone := everyone && changedAll > 0
			if err := q.EndSessionsWithoutTwoStep(ctx, !newlyEveryone); err != nil {
				return err
			}
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "agency.two_step_required", EntityType: "tenant", EntityID: p.TenantID,
			Changes: map[string]any{"required": everyone, "requiredForAdmins": forAdmins}})
	})
	return forAdmins, err
}

// TwoStepUsers is who has two-step sign-in on (for the team list).
func (m *Module) TwoStepUsers(ctx context.Context, p authz.Principal) (map[string]bool, error) {
	out := map[string]bool{}
	err := database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		ids, err := store.New(tx).TwoStepUsers(ctx)
		for _, id := range ids {
			out[id] = true
		}
		return err
	})
	return out, err
}

func firstErr(errs ...error) error {
	for _, e := range errs {
		if e != nil {
			return e
		}
	}
	return nil
}
