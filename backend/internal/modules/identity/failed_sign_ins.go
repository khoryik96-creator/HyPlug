package identity

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/identity/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// Failed sign-ins are recorded in the audit log of the person's company, so
// its security notices (notifications) can tell the owners when someone keeps
// guessing: a wrong password for an account (user.sign_in_failed) or a wrong
// two-step code after the right password (user.two_step_failed), with the
// address it came from. Nothing is recorded for an email no account has.
const (
	ActionSignInFailed  = "user.sign_in_failed"
	ActionTwoStepFailed = "user.two_step_failed"
)

// recordFailedSignIn writes one failed attempt in its own transaction (the
// sign-in's own one is rolled back). A failure to record it is only logged:
// the person still gets the sign-in's own answer.
func (m *Module) recordFailedSignIn(ctx context.Context, tenantID, userID, action, clientAddr string) {
	err := database.InTx(ctx, m.pool, authz.System(tenantID), func(tx pgx.Tx) error {
		return audit.Record(ctx, tx, audit.Entry{Action: action, EntityType: "user", EntityID: userID,
			Changes: map[string]any{"from": clientAddr}})
	})
	if err != nil {
		logx.From(ctx).Warn("could not record a failed sign-in", "error", err)
	}
}

// recordFailedSignInsLater records wrong passwords for these accounts without
// holding up the answer: how long it takes must not tell an email with an
// account (recorded) from one nobody has (nothing to record).
func (m *Module) recordFailedSignInsLater(ctx context.Context, wrong []store.AccountsByEmailRow, clientAddr string) {
	if len(wrong) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	go func() {
		defer cancel()
		for _, a := range wrong {
			m.recordFailedSignIn(ctx, a.TenantID, a.UserID, ActionSignInFailed, clientAddr)
		}
	}()
}

// isSignInFailed says whether err is the "wrong password or code" answer.
func isSignInFailed(err error) bool {
	var e *apperr.Error
	return errors.As(err, &e) && e.Code == api.ErrorCodeSIGNINFAILED
}
