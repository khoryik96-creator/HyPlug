package app_test

import (
	"context"
	"net/http"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Every account email but an invitation (a password reset, a link to
// connect Microsoft, "Microsoft sign-in connected", the morning email) goes
// from the server's mail, sent by nobody: never through anyone's connected
// mailbox, not even the mailbox of the person it is for, whose Sent Items
// would keep the link (and the account) for whoever reads them.
func TestOtherAccountNoticesNeverGoThroughAMailbox(t *testing.T) {
	t.Parallel()
	f := newMicrosoftTest(t, liveServerMail())
	s := newNotifySetup(t, f.a)
	owner, recruiter := s.tenant.Users[api.RoleOwner], s.tenant.Users[api.RoleRecruiter]
	recruiterEmail := "recruiter." + s.tenant.ID + "@test.local"
	org := newGUID()
	f.enable(owner.Token, org, false)
	outlook := &outlookMailFixture{folder: "inbox", sendStatus: http.StatusAccepted}
	connectTestOutlook(t, f.a, owner.Token, http.HandlerFunc(outlook.serve))
	connectTestOutlook(t, f.a, recruiter.Token, http.HandlerFunc(outlook.serve))

	// A password reset they ask for.
	require.Equal(t, http.StatusAccepted, f.a.request(http.MethodPost, "/v1/auth/password-resets", "", map[string]any{"email": recruiterEmail}).Status)
	// A link to connect Microsoft the owner sends them, and the email saying
	// it was connected.
	link := f.reconnectLink(owner.Token, recruiter.ID)
	flow, _ := f.start(map[string]any{"invite": link})
	session(t, f.signInAs(flow, newAccount(org, "sam."+s.tenant.ID+"@test.local").claims(flow)))
	// The morning email.
	res := f.a.request(http.MethodPut, "/v1/notifications/settings", recruiter.Token, map[string]any{"morningEmail": true, "mutedKinds": []string{}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	digestDueNow(t, f.a, s.tenant.ID)

	assert.Empty(t, outlook.sent(), "nothing went through anyone's Outlook")
	data := ""
	for _, m := range mailServer.To(recruiterEmail) {
		data += m.Data
	}
	for _, subject := range []string{"Reset your HyPlug password", "Connect Microsoft sign-in", "Microsoft sign-in connected", "Today:"} {
		assert.Contains(t, data, subject, "from the server's mail")
	}
	var total, throughSomeone int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*), count(*) FILTER (WHERE sent_by <> 'system' OR mailbox_ref IS NOT NULL) FROM email WHERE tenant_id = $1`,
		s.tenant.ID).Scan(&total, &throughSomeone))
	assert.GreaterOrEqual(t, total, 4)
	assert.Zero(t, throughSomeone, "sent by nobody, from no one's mailbox")
}

var inviteLinkRe = regexp.MustCompile(`http://app\.test/#/invite/([0-9a-f]{64})`)

// migrationStatement is the statement of a migration's Up that contains marker.
func migrationStatement(t *testing.T, file, marker string) string {
	t.Helper()
	raw, err := os.ReadFile("../../db/migrations/" + file)
	require.NoError(t, err)
	up, _, _ := strings.Cut(string(raw), "-- +goose Down")
	for _, stmt := range strings.Split(up, ";\n") {
		if strings.Contains(stmt, marker) {
			return stmt
		}
	}
	t.Fatalf("no %q in %s", marker, file)
	return ""
}

// Invitations still unused from before delivered_via was kept are marked
// "mailbox" when their email went from one (it names the mailbox); the rest
// stay unknown, accepted as before.
func TestTheUpdateMarksInvitationsThatWentFromAMailbox(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, liveServerMail())
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	connectTestOutlook(t, a, owner, http.HandlerFunc((&outlookMailFixture{folder: "inbox", sendStatus: http.StatusAccepted}).serve))
	fromMailbox := a.inviteAs(owner, "pat."+tenant.ID+"@test.local", "recruiter")
	fromServer := a.inviteAs(admin, "sam."+tenant.ID+"@test.local", "recruiter")
	require.Equal(t, api.InvitationDeliveryMailbox, fromMailbox.Delivery)
	require.Equal(t, api.InvitationDeliveryServer, fromServer.Delivery)

	ctx := context.Background()
	tx, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	_, err = tx.Exec(ctx, `UPDATE user_link SET delivered_via = NULL WHERE tenant_id = $1`, tenant.ID) // as before the update
	require.NoError(t, err)
	_, err = tx.Exec(ctx, migrationStatement(t, "00216_invite_delivered_via.sql", "UPDATE user_link"))
	require.NoError(t, err)
	via := func(userID string) *string {
		var v *string
		require.NoError(t, tx.QueryRow(ctx, `SELECT delivered_via FROM user_link WHERE user_id = $1 AND kind = 'invite'`, userID).Scan(&v))
		return v
	}
	require.NotNil(t, via(fromMailbox.Member.Id))
	assert.Equal(t, "mailbox", *via(fromMailbox.Member.Id))
	assert.Nil(t, via(fromServer.Member.Id), "not recorded: as before")
}

// An invitation that went from the inviter's own mailbox may have been read
// there (a copy, a delegate, a mail app), so accepting it with Microsoft
// links only an account whose verified address is the one invited. One the
// server's mail sent, or the inviter passed on, links whatever account of
// the company's organisation opens it (a sign-in name that is not their
// HyPlug email), as before.
func TestAMailboxInvitationIsAcceptedWithMicrosoftOnlyByTheAddressInvited(t *testing.T) {
	t.Parallel()
	f := newMicrosoftTest(t, liveServerMail())
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	org := newGUID()
	f.enable(owner, org, false)
	outlook := &outlookMailFixture{folder: "inbox", sendStatus: http.StatusAccepted}
	connectTestOutlook(t, f.a, owner, http.HandlerFunc(outlook.serve))

	pat := "pat." + tenant.ID + "@test.local"
	inv := f.a.inviteAs(owner, pat, "recruiter")
	require.Equal(t, api.InvitationDeliveryMailbox, inv.Delivery)
	runCoreJobsUntilIdle(t, f.a, tenant.ID)
	require.Len(t, outlook.sent(), 1)
	content, _ := outlook.sent()[0].message(t)
	token := inviteLinkRe.FindStringSubmatch(content)
	require.NotNil(t, token, "the link went in the email")
	var via string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT delivered_via FROM user_link WHERE user_id = $1 AND kind = 'invite'`, inv.Member.Id).Scan(&via))
	assert.Equal(t, "mailbox", via, "how it went is kept with the link")

	flow, _ := f.start(map[string]any{"invite": token[1]})
	refused := msRefused(t, f.signInAs(flow, newAccount(org, "someone.else."+tenant.ID+"@test.local").claims(flow)), "other_address")
	assert.Contains(t, refused.Error.Message, "another address")
	flow, _ = f.start(map[string]any{"invite": token[1]})
	unverified := newAccount(org, "mallory."+tenant.ID+"@test.local").claims(flow)
	unverified["email"] = pat // an email an administrator typed: Microsoft does not vouch for it (no xms_edov)
	msRefused(t, f.signInAs(flow, unverified), "other_address")
	flow, _ = f.start(map[string]any{"invite": token[1]})
	assert.Equal(t, inv.Member.Id, f.me(session(t, f.signInAs(flow, newAccount(org, pat).claims(flow)))).User.Id, "the address invited")

	// From the server's mail (the admin has no mailbox): any account of the organisation.
	sam := f.a.inviteAs(admin, "sam."+tenant.ID+"@test.local", "recruiter")
	require.Equal(t, api.InvitationDeliveryServer, sam.Delivery)
	m := inviteLinkRe.FindStringSubmatch(f.lastMailTo(tenant.ID, "sam."+tenant.ID+"@test.local"))
	require.NotNil(t, m)
	flow, _ = f.start(map[string]any{"invite": m[1]})
	signedIn := f.signInAs(flow, newAccount(org, "s.lee."+tenant.ID+"@test.local").claims(flow))
	assert.Equal(t, sam.Member.Id, f.me(session(t, signedIn)).User.Id, "another sign-in name: linked all the same")
}
