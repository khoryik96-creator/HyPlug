package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// liveServerMail sets up the server's own mail (HP_SMTP_*), as on a real
// server: the test mail server, which is not a test inbox's address.
func liveServerMail() map[string]string {
	return map[string]string{"HP_SMTP_HOST": mailServer.Addr, "HP_SMTP_FROM": "no-reply@agency.test", "HP_SMTP_TLS": "none"}
}

// inviteAs invites email as role, with token.
func (a *testApp) inviteAs(token, email, role string) api.Invitation {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/team/invites", token, map[string]any{"email": email, "name": "Pat", "role": role})
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var inv api.Invitation
	res.JSON(&inv)
	if inv.Emailed {
		assert.Nil(a.t, inv.Link, "an emailed invitation's link goes to the person invited only")
		assert.NotContains(a.t, string(res.Body), "/#/invite/")
	}
	return inv
}

// emailRoute is who an email was sent by and whether it went from the
// server's mail (no mailbox), by the address it was sent to.
func emailRoute(t *testing.T, tenantID, to string) (sentBy string, serverMail bool) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT sent_by, mailbox_ref IS NULL FROM email WHERE tenant_id = $1 AND $2 = ANY (to_addresses) ORDER BY created_at DESC LIMIT 1`,
		tenantID, to).Scan(&sentBy, &serverMail))
	return sentBy, serverMail
}

// An invitation's link hands over the account, so a copy of it must not
// stay where others read it. From the inviter's Outlook it is sent with
// Graph's JSON sendMail and saveToSentItems false: no copy in Sent Items
// (their own emails still keep one). So Outlook sends invitations even with
// the server's mail set up, an owner's or admin's too. The inviter is not
// shown the link of an emailed invitation; a reconnect link still goes from
// the server's mail.
func TestInvitationsGoFromOutlookWithNoCopyInSentItems(t *testing.T) {
	t.Parallel()
	f := newMicrosoftTest(t, liveServerMail())
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	f.enable(owner.Token, newGUID(), false)
	outlook := &outlookMailFixture{folder: "inbox", sendStatus: http.StatusAccepted}
	connectTestOutlook(t, f.a, owner.Token, http.HandlerFunc(outlook.serve))

	res := f.a.request(http.MethodPost, "/v1/emails", owner.Token, map[string]any{"to": []string{"someone." + tenant.ID + "@different-domain.test"},
		"subject": "Their own email", "bodyHtml": "<p>Through their mailbox.</p>"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	runCoreJobsUntilIdle(t, f.a, tenant.ID)
	require.Len(t, outlook.sent(), 1, "the fake mailbox works")
	assert.Equal(t, "text/plain", outlook.sent()[0].contentType, "their own email: MIME, a copy kept as always")

	pat, sam := "pat."+tenant.ID+"@test.local", "sam."+tenant.ID+"@test.local"
	for email, role := range map[string]string{pat: "recruiter", sam: "admin"} {
		inv := f.a.inviteAs(owner.Token, email, role)
		assert.Equal(t, api.InvitationDeliveryMailbox, inv.Delivery, "%s: from the inviter's Outlook, even with the server's mail set up", role)
		assert.True(t, inv.Emailed)
	}
	link := f.reconnectLink(owner.Token, recruiter.ID) // from the server's mail (the helper reads it there)
	assert.NotEmpty(t, link)
	runCoreJobsUntilIdle(t, f.a, tenant.ID)

	sends := outlook.sent()
	require.Len(t, sends, 3, "both invitations went through the owner's Outlook; the reconnect link did not")
	for _, s := range sends[1:] {
		content, savedToSentItems := s.message(t)
		assert.False(t, savedToSentItems, "no copy of the link in the owner's Sent Items")
		assert.Contains(t, content, "invited you")
		assert.Contains(t, content, "http://app.test/#/invite/", "with its link")
	}
	assert.Empty(t, mailServer.To(pat), "not from the server's mail")
	sentBy, serverMail := emailRoute(t, tenant.ID, "recruiter."+tenant.ID+"@test.local")
	assert.Equal(t, "system", sentBy, "the reconnect link: sent by nobody, in no one's sent mail")
	assert.True(t, serverMail)
}

// Google and SMTP mailboxes always keep a copy of what they send, so they
// send an invitation only when the server cannot (its mail not set up, or a
// test inbox), and never an owner's or admin's: that one goes from the
// server's mail if it is live, else nobody's (the link is shown to pass on).
func TestGoogleAndSMTPMailboxesSendInvitationsOnlyWithoutLiveServerMail(t *testing.T) {
	t.Parallel()
	for _, live := range []bool{false, true} {
		var a *testApp
		if live {
			a = newTestApp(t, liveServerMail())
		} else {
			a = newTestApp(t)
		}
		tenant := testutil.Current.NewTenant(t, api.RoleOwner)
		owner := tenant.Users[api.RoleOwner].Token
		mailbox := "sender." + tenant.ID + "@agency.test"
		res := a.request(http.MethodPut, "/v1/mailbox", owner, smtpMailboxBody(t, mailbox, mailServer.Addr))
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

		pat, sam := "pat."+tenant.ID+"@test.local", "sam."+tenant.ID+"@test.local"
		recruiter, admin := a.inviteAs(owner, pat, "recruiter"), a.inviteAs(owner, sam, "admin")
		runCoreJobsUntilIdle(t, a, tenant.ID)
		if live {
			assert.Equal(t, api.InvitationDeliveryServer, recruiter.Delivery, "the server's mail: no copy in the SMTP mailbox's sent mail")
			assert.Equal(t, api.InvitationDeliveryServer, admin.Delivery)
			for _, to := range []string{pat, sam} {
				msgs := mailServer.To(to)
				require.Len(t, msgs, 1, to)
				assert.NotContains(t, msgs[0].Data, mailbox, "not from the owner's mailbox")
				_, serverMail := emailRoute(t, tenant.ID, to)
				assert.True(t, serverMail)
			}
			continue
		}
		assert.Equal(t, api.InvitationDeliveryMailbox, recruiter.Delivery, "nothing else can send it")
		msgs := mailServer.To(pat)
		require.Len(t, msgs, 1)
		assert.Contains(t, msgs[0].Data, mailbox, "from the owner's mailbox")
		assert.Equal(t, api.InvitationDeliveryNone, admin.Delivery, "an admin's invitation never stays in a mailbox's sent mail")
		assert.False(t, admin.Emailed)
		require.NotNil(t, admin.Link, "the link, to pass on")
		assert.Contains(t, *admin.Link, "/#/invite/")
		_, serverMail := emailRoute(t, tenant.ID, sam)
		assert.True(t, serverMail, "queued for the server's mail all the same (it fails, and says so, without it)")
	}
}

// Without the server's own mail (HP_SMTP_* not set up) and no mailbox,
// nothing can send an invitation: the answer says so, with the link to pass
// on.
func TestAnInvitationNobodyCanSendShowsItsLink(t *testing.T) {
	t.Parallel()
	a := newTestApp(t) // no HP_SMTP_HOST: the server's mail is not set up
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	none := a.inviteAs(tenant.Users[api.RoleAdmin].Token, "sam."+tenant.ID+"@test.local", "recruiter")
	assert.Equal(t, api.InvitationDeliveryNone, none.Delivery)
	assert.False(t, none.Emailed, "not on its way: pass the link on another way")
	require.NotNil(t, none.Link)
	assert.Contains(t, *none.Link, "http://")
}

// An invitation must arrive: when the inviter's mailbox cannot send it
// (signed out, refused), it goes from the server's mail, when that is live.
func TestAnInvitationGoesFromTheServerWhenTheMailboxCannotSendIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, liveServerMail())
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	outlook := &outlookMailFixture{folder: "inbox", sendStatus: http.StatusForbidden} // its authorization was withdrawn
	connectTestOutlook(t, a, owner, http.HandlerFunc(outlook.serve))
	pat := "pat." + tenant.ID + "@test.local"
	inv := a.inviteAs(owner, pat, "recruiter")
	assert.Equal(t, api.InvitationDeliveryMailbox, inv.Delivery)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	require.Len(t, outlook.sent(), 1, "Outlook was tried")
	msgs := mailServer.To(pat)
	require.Len(t, msgs, 1, "then the server's mail sent it")
	assert.Contains(t, strings.ReplaceAll(msgs[0].Data, "=\r\n", ""), "/#/invite/")
	var status string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT status FROM email WHERE tenant_id = $1 AND $2 = ANY (to_addresses)`, tenant.ID, pat).Scan(&status))
	assert.Equal(t, "sent", status)
}

// The Team page says how each invitation email went: sent, or failed with the
// mail server's answer (it used to say "emailed" for one the server refused).
func TestTheTeamPageSaysHowEachInvitationWent(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, liveServerMail())
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	for _, email := range []string{"pat." + tenant.ID + "@test.local", "refused." + tenant.ID + "@test.local"} {
		res := a.request(http.MethodPost, "/v1/team/invites", owner, map[string]any{"email": email, "name": "Pat", "role": "recruiter"})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	var queued api.TeamList
	a.request(http.MethodGet, "/v1/team", owner, nil).JSON(&queued)
	for _, m := range queued.Items {
		if m.Status == api.TeamStatusInvited {
			require.NotNil(t, m.InvitationEmail, m.Email)
			assert.Equal(t, api.EmailStatusQueued, m.InvitationEmail.Status, "waiting to be sent: %s", m.Email)
		}
	}
	runCoreJobsUntilIdle(t, a, tenant.ID)
	var team api.TeamList
	a.request(http.MethodGet, "/v1/team", owner, nil).JSON(&team)
	states := map[string]api.InvitationEmail{}
	for _, m := range team.Items {
		if m.InvitationEmail != nil {
			states[strings.SplitN(m.Email, ".", 2)[0]] = *m.InvitationEmail
		}
	}
	require.Len(t, states, 2, "the owner, active, has none")
	assert.Equal(t, api.EmailStatusSent, states["pat"].Status)
	assert.True(t, states["pat"].Error.IsNull())
	assert.Equal(t, api.EmailStatusFailed, states["refused"].Status)
	assert.Contains(t, states["refused"].Error.MustGet(), "550", "with the mail server's answer")
}
