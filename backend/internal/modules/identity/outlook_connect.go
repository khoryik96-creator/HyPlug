package identity

// Connecting Outlook at sign-in: a company that signs in with Microsoft may
// ask, in the same Microsoft consent, for each person's Outlook mail and
// calendar too (MicrosoftSignIn.ConnectsOutlook, entra.OutlookScope; of
// someone known, only what they may use: flowScope). Once
// they are signed in, the grant goes to whoever keeps mailboxes and calendars
// (the emails and calendars modules, wired in internal/app): they connect
// it, or refresh a connection of the same account, and leave one of another
// account alone. Nothing about it ever fails the sign-in.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/identity/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/entra"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// OutlookGrant is what a Microsoft sign-in that asked for Outlook gives:
// Graph tokens of the app the sign-in went through.
type OutlookGrant struct {
	ClientID                  string
	AccessToken, RefreshToken string
	ExpiresIn                 int    // seconds
	Scope                     string // what was granted
}

// OutlookConnector connects a signed-in person's Outlook mail and calendar
// with a grant (and says nothing: what it could not connect, the person
// connects as before, in Settings).
type OutlookConnector interface {
	ConnectOutlook(ctx context.Context, p authz.Principal, g OutlookGrant)
}

// ConnectOutlookWith gives the module what connects Outlook at sign-in.
func (m *Module) ConnectOutlookWith(c OutlookConnector) { m.outlook = c }

// outlookGrant is the grant of a sign-in that asked for Outlook, when
// Microsoft gave one (nil otherwise: the person may have declined part of it).
func outlookGrant(asked bool, clientID string, t entra.Tokens) *OutlookGrant {
	if !asked || t.AccessToken == "" || t.RefreshToken == "" {
		return nil
	}
	return &OutlookGrant{ClientID: clientID, AccessToken: t.AccessToken, RefreshToken: t.RefreshToken, ExpiresIn: t.ExpiresIn, Scope: t.Scope}
}

// connectOutlook hands a sign-in's grant over, as the person just signed in.
func (m *Module) connectOutlook(ctx context.Context, sess Session, g *OutlookGrant) {
	if g == nil || m.outlook == nil {
		return
	}
	p, err := m.Authenticate(ctx, sess.Token)
	if err != nil {
		logx.From(ctx).Warn("microsoft sign-in: Outlook not connected", "error", err)
		return
	}
	m.handOutlook(ctx, p, *g)
}

// handOutlook hands a grant over, as p, if the company still connects
// Outlook at sign-in: it was read when the sign-in started, and an owner may
// have turned it off since.
func (m *Module) handOutlook(ctx context.Context, p authz.Principal, g OutlookGrant) {
	if m.outlook == nil {
		return
	}
	var on bool
	err := database.InTx(ctx, m.pool, p, func(tx pgx.Tx) error {
		s, err := store.New(tx).MicrosoftSettings(ctx)
		on = s.MicrosoftConnectsOutlook
		return err
	})
	if err != nil {
		logx.From(ctx).Warn("microsoft sign-in: Outlook not connected", "error", err)
		return
	}
	if !on {
		logx.From(ctx).Info("microsoft sign-in: Outlook not connected", "reason", "the company stopped connecting Outlook at sign-in meanwhile")
		return
	}
	m.outlook.ConnectOutlook(ctx, p, g)
}

// flowScope is what a sign-in asks Microsoft for: who the person is and,
// while the company connects Outlook at sign-in, their mail and calendar.
// When the sign-in is for someone known (an invitation, a reconnect link,
// connecting from Your account), only what they may use: the mail if they
// send email, the calendar if they use it. Anyone else's sign-in asks for
// both: who they are is known only once Microsoft answers.
func (m *Module) flowScope(ctx context.Context, route msRoute) (string, error) {
	if !route.outlook {
		return entra.Scope, nil
	}
	if route.userID == "" || route.tenantID == "" {
		return entra.OutlookScope, nil
	}
	scope := entra.Scope
	err := database.InTx(ctx, m.pool, authz.System(route.tenantID), func(tx pgx.Tx) error {
		q := store.New(tx)
		u, err := q.UserAuth(ctx, route.userID)
		if err != nil {
			return err
		}
		p, err := principalOf(ctx, q, u)
		scope = entra.OutlookScopeFor(p.Can(api.PermissionEmailsSend), p.Can(api.PermissionCalendarsUse))
		return err
	})
	return scope, err
}
