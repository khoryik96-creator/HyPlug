package app_test

import (
	"net/http"
	"regexp"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// connectsOutlook turns connecting Outlook at sign-in on or off.
func (o *outlookSignIn) connectsOutlook(owner, org string, on bool) {
	o.t.Helper()
	res := o.a.request(http.MethodPut, "/v1/agency/microsoft-sign-in", owner, map[string]any{"enabled": true, "organisationId": org, "required": false, "connectsOutlook": on})
	require.Equal(o.t, http.StatusOK, res.Status, "%s", res.Body)
}

func (o *outlookSignIn) mailboxIs(address string) {
	o.mu.Lock()
	o.mailbox = address
	o.mu.Unlock()
}

func (o *outlookSignIn) graphAsked() (mail, calendar int) {
	o.mu.Lock()
	defer o.mu.Unlock()
	return o.asked.mail, o.asked.calendar
}

// Outlook connected at sign-in is only for those who may use it: someone
// who neither sends email nor uses the calendar gets neither connected (and
// Graph is not asked whose the tokens are). Who signs in from the company's
// page is known only once Microsoft answers, so that consent still asks.
func TestOutlookAtSignInConnectsOnlyWhatThePersonMayUse(t *testing.T) {
	t.Parallel()
	o := newOutlookSignIn(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	org := newGUID()
	o.enable(owner, org, false)
	o.connectsOutlook(owner, org, true)
	slug := o.me(owner).Tenant.CareersSlug
	o.a.setRole(owner, "recruiter", map[string]any{"version": 0, "candidateScope": "all", "jobCandidates": true,
		"permissions": withoutPerms(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionEmailsSend, api.PermissionCalendarsUse)}, http.StatusOK)
	email := emailOf(api.RoleRecruiter, tenant.ID)
	o.mailboxIs(email)

	_, flow := o.signIn(slug, newAccount(org, email))
	assert.Contains(t, flow.scope, "Mail.Send", "not known yet: asked")
	mail, calendar := o.graphAsked()
	assert.Zero(t, mail, "no mailbox for someone who does not send email")
	assert.Zero(t, calendar, "no calendar for someone who does not use it")
	assert.Empty(t, audited(t, tenant.ID, "mailbox.connected"))
	assert.Empty(t, audited(t, tenant.ID, "calendar.connected"))
}

// Someone known when the sign-in starts (an invitation, a reconnect link,
// connecting from Your account) is asked only for the Outlook they may use,
// and what they consent to is connected.
func TestOutlookIsAskedOfSomeoneKnownOnlyAsTheyMayUseIt(t *testing.T) {
	t.Parallel()
	o := newOutlookSignIn(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	org := newGUID()
	o.enable(owner.Token, org, false)
	o.connectsOutlook(owner.Token, org, true)
	restricted := withoutPerms(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionEmailsSend, api.PermissionCalendarsUse)
	o.a.setRole(owner.Token, "recruiter", map[string]any{"version": 0, "candidateScope": "all", "jobCandidates": true, "permissions": restricted}, http.StatusOK)

	// An invitation for a recruiter (who neither sends email nor uses the calendar here): who they are, nothing more.
	res := o.a.request(http.MethodPost, "/v1/team/invites", owner.Token, map[string]any{"email": "pat." + tenant.ID + "@test.local", "name": "Pat", "role": "recruiter"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var inv api.Invitation
	res.JSON(&inv)
	require.NotNil(t, inv.Link, "this server mails nothing for real: the link is shown")
	_, flow := o.signInWith(map[string]any{"invite": regexp.MustCompile(`[0-9a-f]{64}$`).FindString(*inv.Link)}, newAccount(org, "pat."+tenant.ID+"@test.local"))
	assert.Equal(t, "openid profile email", flow.scope, "an invitation asks only what they may use")

	// A reconnect link for someone given a named role that sends email (no calendar): the mail only.
	mailer := o.a.namedRole(owner.Token, "Mailer", "recruiter", append(restricted, api.PermissionEmailsSend))
	res = o.a.request(http.MethodPatch, "/v1/team/"+recruiter.ID, owner.Token, map[string]any{"namedRoleId": mailer.Id})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	email := emailOf(api.RoleRecruiter, tenant.ID)
	o.mailboxIs(email)
	link := o.reconnectLink(owner.Token, recruiter.ID)
	token, flow := o.signInWith(map[string]any{"invite": link}, newAccount(org, email))
	assert.Contains(t, flow.scope, "Mail.Send")
	assert.NotContains(t, flow.scope, "Calendars", "not asked to consent to a calendar they cannot use")
	assert.True(t, mailboxOf(t, o.a, token).Connected, "the mailbox is connected with the reconnect link's sign-in")
	_, calendar := o.graphAsked()
	assert.Zero(t, calendar)

	// Connecting from Your account (an owner: both): connected as at sign-in.
	setPassword(t, owner.ID, testPassword)
	ownerEmail := emailOf(api.RoleOwner, tenant.ID)
	o.mailboxIs(ownerEmail)
	flow, res = o.startConnecting(owner.Token, map[string]any{"password": testPassword})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Contains(t, flow.scope, "Mail.Send")
	assert.Contains(t, flow.scope, "Calendars.ReadWrite")
	res = o.finishConnecting(owner.Token, o.ticket(flow, o.grant(flow, newAccount(org, ownerEmail))), flow.binding)
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	assert.True(t, mailboxOf(t, o.a, owner.Token).Connected, "Your account's connect connects Outlook too")
	assert.True(t, calendarOf(t, o.a, owner.Token).Connected)
}

// Connecting Outlook at sign-in turned off while someone was signing in:
// their sign-in connects nothing (it asked for Outlook when it started).
func TestOutlookIsNotConnectedOnceTurnedOffMidSignIn(t *testing.T) {
	t.Parallel()
	o := newOutlookSignIn(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	org := newGUID()
	o.enable(owner, org, false)
	o.connectsOutlook(owner, org, true)
	slug := o.me(owner).Tenant.CareersSlug
	email := emailOf(api.RoleRecruiter, tenant.ID)
	o.mailboxIs(email)

	flow, res := o.start(map[string]any{"company": slug})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	require.Contains(t, flow.scope, "Mail.Send")
	code := o.grant(flow, newAccount(org, email))
	o.connectsOutlook(owner, org, false)
	token := session(t, o.complete(o.ticket(flow, code), flow.binding, ""))
	assert.False(t, mailboxOf(t, o.a, token).Connected)
	assert.False(t, calendarOf(t, o.a, token).Connected)
	mail, calendar := o.graphAsked()
	assert.Zero(t, mail+calendar)
}
