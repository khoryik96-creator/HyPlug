package app_test

import (
	"context"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestOutlookSuggestsTheAddressesInYourOwnMail(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	token, coworker := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	setupOutlookMail(t, a, token)
	require.Equal(t, 204, a.request("POST", "/v1/outlook/mail", token, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	suggest := func(bearer, typed string) []api.OutlookAddress {
		r := a.request("GET", "/v1/outlook/addresses?q="+typed, bearer, nil)
		require.Equal(t, 200, r.Status, "%s", r.Body)
		var out api.OutlookAddressList
		r.JSON(&out)
		return out.Items
	}
	all := suggest(token, "")
	require.Len(t, all, 1, "Nadia wrote; the recruiter's own address is not suggested: %+v", all)
	assert.Equal(t, "nadia@example.test", all[0].Address)
	assert.Equal(t, "Nadia Rahman", all[0].Name.MustGet(), "named as her own mail names her")
	assert.Len(t, suggest(token, "NADIA@"), 1, "part of the address, in any case")
	assert.Len(t, suggest(token, "rahman"), 1, "part of the name")
	assert.Empty(t, suggest(token, "lina"))
	assert.Empty(t, suggest(coworker, ""), "no one else's mail is suggested")
	assert.Equal(t, 400, a.request("GET", "/v1/outlook/addresses?q="+strings.Repeat("a", 101), token, nil).Status)

	// People they wrote to and who wrote to them: never a Reply-To someone
	// else set, nor mail in Junk or Deleted.
	ctx := context.Background()
	var mailbox, own, inbox string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT b.id, b.address, f.id FROM email_mailbox b
		JOIN email_outlook_folder f ON f.mailbox_id = b.id AND f.kind = 'inbox' WHERE b.tenant_id = $1 AND b.user_id = $2`,
		tenant.ID, tenant.Users[api.RoleRecruiter].ID).Scan(&mailbox, &own, &inbox))
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	for _, kind := range []string{"junkemail", "deleteditems"} {
		exec(`INSERT INTO email_outlook_folder (mailbox_id, tenant_id, user_id, remote_id, name, kind) VALUES ($1, $2, $3, 'test-' || $4, $4, $4) ON CONFLICT DO NOTHING`,
			mailbox, tenant.ID, tenant.Users[api.RoleRecruiter].ID, kind)
	}
	message := func(folderKind, remote, sender string, participants []string) {
		t.Helper()
		exec(`INSERT INTO email_outlook_message (mailbox_id, tenant_id, user_id, folder_id, remote_id, conversation, subject, sender, participants,
			received_at, changed_at, is_read, is_draft, has_attachments)
			SELECT $1, $2, $3, f.id, $5, $5, 'Hello', $6, $7, now(), now(), true, false, false FROM email_outlook_folder f WHERE f.mailbox_id = $1 AND f.kind = $4 LIMIT 1`,
			mailbox, tenant.ID, tenant.Users[api.RoleRecruiter].ID, folderKind, remote, sender, participants)
	}
	message("inbox", "m-reply-to", "boss@example.test", []string{"boss@example.test", strings.ToLower(own), "phish@example.test"}) // phish: its Reply-To
	message("inbox", "m-sent", strings.ToLower(own), []string{strings.ToLower(own), "colleague@example.test"})
	message("junkemail", "m-junk", "spam@example.test", []string{"spam@example.test", strings.ToLower(own)})
	message("deleteditems", "m-deleted", "gone@example.test", []string{"gone@example.test", strings.ToLower(own)})
	var got []string
	for _, s := range suggest(token, "") {
		got = append(got, s.Address)
	}
	assert.ElementsMatch(t, []string{"nadia@example.test", "boss@example.test", "colleague@example.test"}, got)
}

// Without Outlook too: the emails sent from HyPlug are remembered (to, cc and
// bcc, most used first), an address one bounced from is not suggested, and a
// colleague's emails are not.
func TestAddressesYouEmailedFromHyPlugAreSuggested(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	token, coworker := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	siti := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aminah", "email": "siti.aminah@mail.example"})
	send := func(bearer string, to, cc, bcc []string) string {
		r := a.request("POST", "/v1/emails", bearer, map[string]any{"to": to, "cc": cc, "bcc": bcc, "subject": "Hello", "bodyHtml": "<p>Hello</p>", "candidateId": siti.Id})
		require.Equal(t, 202, r.Status, "%s", r.Body)
		var e struct {
			ID string `json:"id"`
		}
		r.JSON(&e)
		return e.ID
	}
	send(token, []string{"Siti.Aminah@mail.example"}, []string{"hr@contoh.example"}, []string{})
	send(token, []string{"siti.aminah@mail.example"}, []string{}, []string{"boss@hyppies.example"})
	gone := send(token, []string{"siti.aminah@mail.example"}, []string{"old.hr@contoh.example"}, []string{})
	send(coworker, []string{"siti.aminah@mail.example"}, []string{"secret@colleague.example"}, []string{})
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE email SET bounced_to = ARRAY['old.hr@contoh.example'], bounced_at = now() WHERE id = $1`, gone)
	require.NoError(t, err)

	suggest := func(typed string) []string {
		r := a.request("GET", "/v1/outlook/addresses?q="+typed, token, nil)
		require.Equal(t, 200, r.Status, "%s", r.Body)
		var out api.OutlookAddressList
		r.JSON(&out)
		addresses := []string{}
		for _, s := range out.Items {
			addresses = append(addresses, s.Address)
		}
		return addresses
	}
	all := suggest("")
	require.NotEmpty(t, all)
	assert.Equal(t, "siti.aminah@mail.example", all[0], "the most written to first, in lower case")
	assert.ElementsMatch(t, []string{"siti.aminah@mail.example", "hr@contoh.example", "boss@hyppies.example"}, all,
		"to, cc and bcc; never an address that bounced; never a colleague's")
	assert.Equal(t, []string{"hr@contoh.example"}, suggest("CONTOH"), "as typed, in any case")
}
