package app_test

// Contacts and companies belong to someone, like candidates; the candidate,
// contact and company lists filter by owner (one or more people, "me" or
// "none"), together with every other filter, search and paging.

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// ownersQuery is ?owner=a&owner=b… plus any other parameters.
func ownersQuery(owners []string, more ...string) string {
	v := url.Values{}
	for _, o := range owners {
		v.Add("owner", o)
	}
	for i := 0; i+1 < len(more); i += 2 {
		v.Add(more[i], more[i+1])
	}
	return "?" + v.Encode()
}

func (a *testApp) companyNames(token, query string) []string {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/companies"+query, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var page api.CompanyPage
	res.JSON(&page)
	out := []string{}
	for _, c := range page.Items {
		out = append(out, c.Name)
	}
	slices.Sort(out)
	return out
}

func (a *testApp) contactNames(token, query string) []string {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/contacts"+query, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var page api.ContactPage
	res.JSON(&page)
	out := []string{}
	for _, c := range page.Items {
		out = append(out, c.FullName)
	}
	slices.Sort(out)
	return out
}

// ownerChange is the audit entry of a record's owner changing: its changes.
func ownerChange(t *testing.T, tenantID, action, entityID string) map[string]any {
	t.Helper()
	var raw []byte
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT changes FROM audit_log
		WHERE tenant_id = $1 AND action = $2 AND entity_id = $3 ORDER BY created_at DESC LIMIT 1`, tenantID, action, entityID).Scan(&raw))
	var changes map[string]any
	require.NoError(t, json.Unmarshal(raw, &changes))
	return changes
}

func TestContactsAndCompaniesBelongToWhoeverAddsThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer, api.RoleViewer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	viewer := tenant.Users[api.RoleViewer].Token
	elsewhere := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter]

	company := a.createCompany(recruiter.Token, map[string]any{"name": "Maju Foods Sdn Bhd"})
	assert.Equal(t, recruiter.ID, company.OwnerId.MustGet(), "whoever adds a company owns it")
	assert.Equal(t, "Test recruiter", company.OwnerName.MustGet())
	contact := a.createContact(sourcer.Token, map[string]any{"companyId": company.Id, "firstName": "Aisyah", "lastName": "Rahman"})
	assert.Equal(t, sourcer.ID, contact.OwnerId.MustGet(), "whoever adds a contact owns it")
	assert.Equal(t, sourcer.ID, a.contact(owner.Token, contact.Id).OwnerId.MustGet())

	var companies api.CompanyPage
	a.request(http.MethodGet, "/v1/companies", viewer, nil).JSON(&companies)
	require.Len(t, companies.Items, 1)
	assert.Equal(t, recruiter.ID, companies.Items[0].OwnerId.MustGet(), "the list says who owns each")
	assert.Equal(t, "Test recruiter", companies.Items[0].OwnerName.MustGet())
	var contacts api.ContactPage
	a.request(http.MethodGet, "/v1/contacts", viewer, nil).JSON(&contacts)
	require.Len(t, contacts.Items, 1)
	assert.Equal(t, "Test sourcer", contacts.Items[0].OwnerName.MustGet())

	for _, r := range []struct{ path, action, id, from string }{
		{"/v1/companies/" + company.Id + "/owner", "company.owner_changed", company.Id, recruiter.ID},
		{"/v1/contacts/" + contact.Id + "/owner", "contact.owner_changed", contact.Id, sourcer.ID},
	} {
		assert.Equal(t, http.StatusForbidden, a.request(http.MethodPut, r.path, viewer, map[string]any{"ownerId": owner.ID}).Status, "only who may edit it")
		res := a.request(http.MethodPut, r.path, recruiter.Token, map[string]any{"ownerId": elsewhere.ID})
		assert.Equal(t, []string{"ownerId"}, fieldNames(t, res.Error()), "a user of another company is refused")
		res = a.request(http.MethodPut, r.path, recruiter.Token, map[string]any{"ownerId": owner.ID})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var got struct {
			OwnerID   *string `json:"ownerId"`
			OwnerName *string `json:"ownerName"`
			Version   int     `json:"version"`
		}
		res.JSON(&got)
		require.NotNil(t, got.OwnerID)
		assert.Equal(t, owner.ID, *got.OwnerID)
		assert.Equal(t, "Test owner", *got.OwnerName)
		assert.Equal(t, 2, got.Version, "a change: a form loaded before is stale")
		assert.Equal(t, map[string]any{"ownerId": map[string]any{"from": r.from, "to": owner.ID}}, ownerChange(t, tenant.ID, r.action, r.id),
			"audited, with ids only")

		res = a.request(http.MethodPut, r.path, recruiter.Token, map[string]any{"ownerId": nil})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		got.OwnerID = nil
		res.JSON(&got)
		assert.Nil(t, got.OwnerID, "nobody's")
	}

	// A merge: the record kept takes the duplicate's owner when it has none.
	dup := a.createContact(recruiter.Token, map[string]any{"companyId": company.Id, "firstName": "Aisyah", "lastName": "Rahman", "email": "aisyah@maju.example"})
	res := a.request(http.MethodPost, "/v1/contacts/"+contact.Id+"/merge", owner.Token, map[string]any{"duplicateId": dup.Id, "version": a.contact(owner.Token, contact.Id).Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, recruiter.ID, a.contact(owner.Token, contact.Id).OwnerId.MustGet())
	dupCompany := a.createCompany(sourcer.Token, map[string]any{"name": "Maju Foods Berhad"})
	var kept api.Company
	a.request(http.MethodGet, "/v1/companies/"+company.Id, owner.Token, nil).JSON(&kept)
	res = a.request(http.MethodPost, "/v1/companies/"+company.Id+"/merge", owner.Token, map[string]any{"duplicateId": dupCompany.Id, "version": kept.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&kept)
	assert.Equal(t, sourcer.ID, kept.OwnerId.MustGet())
	assert.Equal(t, "Test sourcer", kept.OwnerName.MustGet())

	// Someone who left owns what they owned (shown by name) but cannot be given more.
	other := a.createContact(sourcer.Token, map[string]any{"companyId": company.Id, "firstName": "Wei", "lastName": "Ling"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/team/"+sourcer.ID, owner.Token, map[string]any{"active": false}).Status)
	assert.Equal(t, "Test sourcer", a.contact(owner.Token, other.Id).OwnerName.MustGet())
	res = a.request(http.MethodPut, "/v1/contacts/"+contact.Id+"/owner", owner.Token, map[string]any{"ownerId": sourcer.ID})
	assert.Equal(t, []string{"ownerId"}, fieldNames(t, res.Error()), "an active user only")
}

func TestContactAndCompanyListsFilterByOwner(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer)
	admin, recruiter, sourcer := tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]

	maju := a.createCompany(recruiter.Token, map[string]any{"name": "Maju Foods", "type": "prospect"})
	a.createCompany(recruiter.Token, map[string]any{"name": "Maju Logistik"})
	a.createCompany(sourcer.Token, map[string]any{"name": "Kenanga Bank"})
	nobodys := a.createCompany(admin.Token, map[string]any{"name": "Sinar Maju Holdings"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/companies/"+nobodys.Id+"/owner", admin.Token, map[string]any{"ownerId": nil}).Status)

	assert.Equal(t, []string{"Kenanga Bank", "Maju Foods", "Maju Logistik", "Sinar Maju Holdings"}, a.companyNames(admin.Token, ""), "none chosen: everyone's")
	assert.Equal(t, []string{"Maju Foods", "Maju Logistik"}, a.companyNames(admin.Token, ownersQuery([]string{recruiter.ID})))
	assert.Equal(t, []string{"Kenanga Bank", "Maju Foods", "Maju Logistik"}, a.companyNames(admin.Token, ownersQuery([]string{recruiter.ID, sourcer.ID})), "several people")
	assert.Equal(t, []string{"Kenanga Bank"}, a.companyNames(sourcer.Token, ownersQuery([]string{"me"})), "me")
	assert.Equal(t, []string{"Sinar Maju Holdings"}, a.companyNames(admin.Token, ownersQuery([]string{"none"})), "nobody's")
	assert.Equal(t, []string{"Kenanga Bank", "Sinar Maju Holdings"}, a.companyNames(sourcer.Token, ownersQuery([]string{"me", "none"})))
	assert.Equal(t, []string{"Maju Foods", "Maju Logistik"}, a.companyNames(admin.Token, ownersQuery([]string{recruiter.ID, sourcer.ID}, "q", "maju")),
		"with a search")
	assert.Equal(t, []string{"Maju Foods"}, a.companyNames(admin.Token, ownersQuery([]string{recruiter.ID, sourcer.ID}, "q", "maju", "type", "prospect")), "with another filter")
	// Paging: a page at a time, only theirs on every page.
	var seen []string
	query := ownersQuery([]string{recruiter.ID, "none"}, "limit", "1")
	for range 5 {
		res := a.request(http.MethodGet, "/v1/companies"+query, admin.Token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var page api.CompanyPage
		res.JSON(&page)
		require.Len(t, page.Items, 1)
		seen = append(seen, page.Items[0].Name)
		if page.NextCursor.IsNull() {
			break
		}
		next := page.NextCursor.MustGet()
		query = ownersQuery([]string{recruiter.ID, "none"}, "limit", "1", "cursor", next)
	}
	slices.Sort(seen)
	assert.Equal(t, []string{"Maju Foods", "Maju Logistik", "Sinar Maju Holdings"}, seen)
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodGet, "/v1/companies?owner=bob", admin.Token, nil).Status, "a user id, me or none")

	rows := csvRows(t, a.request(http.MethodGet, "/v1/companies/export"+ownersQuery([]string{sourcer.ID}, "format", "csv"), admin.Token, nil))
	require.Len(t, rows, 2, "the export keeps the filter")
	assert.Equal(t, "Kenanga Bank", rows[1][0])
	assert.Equal(t, "Test sourcer", rows[1][column(rows, "Owner")])

	a.createContact(recruiter.Token, map[string]any{"companyId": maju.Id, "firstName": "Aisyah", "lastName": "Rahman", "role": "hr"})
	a.createContact(recruiter.Token, map[string]any{"companyId": maju.Id, "firstName": "Aina", "lastName": "Lim", "role": "hiring_manager"})
	a.createContact(sourcer.Token, map[string]any{"companyId": maju.Id, "firstName": "Aidil", "lastName": "Hassan", "role": "hr"})
	gone := a.createContact(admin.Token, map[string]any{"companyId": maju.Id, "firstName": "Wei", "lastName": "Ling", "role": "hr"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/contacts/"+gone.Id+"/owner", admin.Token, map[string]any{"ownerId": nil}).Status)

	assert.Equal(t, []string{"Aina Lim", "Aisyah Rahman"}, a.contactNames(admin.Token, ownersQuery([]string{recruiter.ID})))
	assert.Equal(t, []string{"Aidil Hassan", "Aina Lim", "Aisyah Rahman"}, a.contactNames(admin.Token, ownersQuery([]string{recruiter.ID, sourcer.ID})))
	assert.Equal(t, []string{"Aidil Hassan"}, a.contactNames(sourcer.Token, ownersQuery([]string{"me"})))
	assert.Equal(t, []string{"Wei Ling"}, a.contactNames(admin.Token, ownersQuery([]string{"none"})))
	assert.Equal(t, []string{"Aidil Hassan", "Aisyah Rahman"}, a.contactNames(admin.Token, ownersQuery([]string{recruiter.ID, sourcer.ID}, "q", "ai", "role", "hr")),
		"with a search and a role")
	var page api.ContactPage
	a.request(http.MethodGet, "/v1/contacts"+ownersQuery([]string{recruiter.ID, sourcer.ID}, "limit", "2"), admin.Token, nil).JSON(&page)
	require.Len(t, page.Items, 2)
	next := page.NextCursor.MustGet()
	a.request(http.MethodGet, "/v1/contacts"+ownersQuery([]string{recruiter.ID, sourcer.ID}, "limit", "2", "cursor", next), admin.Token, nil).JSON(&page)
	require.Len(t, page.Items, 1, "the next page: the third of theirs, not nobody's")
	assert.NotEqual(t, "Wei Ling", page.Items[0].FullName)

	contacts := csvRows(t, a.request(http.MethodGet, "/v1/contacts/export"+ownersQuery([]string{"none"}, "format", "csv"), admin.Token, nil))
	require.Len(t, contacts, 2)
	assert.Equal(t, "Wei Ling", contacts[1][0])
	assert.Empty(t, contacts[1][column(contacts, "Owner")])
}

func TestCandidateListFiltersBySeveralOwners(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	a.createCandidate(recruiter.Token, map[string]any{"firstName": "Siti", "lastName": "Aminah", "tags": []string{"finance"}})
	a.createCandidate(recruiter.Token, map[string]any{"firstName": "Siti", "lastName": "Nur"})
	a.createCandidate(sourcer.Token, map[string]any{"firstName": "Siti", "lastName": "Zara", "tags": []string{"finance"}})
	a.createCandidate(owner.Token, map[string]any{"firstName": "Ahmad", "lastName": "Faiz"})
	nobodys := a.createCandidate(owner.Token, map[string]any{"firstName": "Siti", "lastName": "Hawa"})
	require.Equal(t, http.StatusNoContent, a.request(http.MethodPut, "/v1/candidates/"+nobodys.Id+"/owner", owner.Token, map[string]any{"ownerId": nil}).Status)

	names := func(token, query string) []string {
		t.Helper()
		res := a.request(http.MethodGet, "/v1/candidates"+query, token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var page api.CandidatePage
		res.JSON(&page)
		out := []string{}
		for _, c := range page.Items {
			out = append(out, c.FullName)
		}
		slices.Sort(out)
		return out
	}
	assert.Len(t, names(owner.Token, ""), 5)
	assert.Equal(t, []string{"Siti Aminah", "Siti Nur", "Siti Zara"}, names(owner.Token, ownersQuery([]string{recruiter.ID, sourcer.ID})), "several people")
	assert.Equal(t, []string{"Siti Zara"}, names(sourcer.Token, "?owner=me"), "the one owner older pages send still works")
	assert.Equal(t, []string{"Siti Hawa"}, names(owner.Token, ownersQuery([]string{"none"})))
	assert.Equal(t, []string{"Siti Aminah", "Siti Hawa", "Siti Nur"}, names(owner.Token, ownersQuery([]string{recruiter.ID, "none"}, "q", "siti")), "with a search")
	assert.Equal(t, []string{"Siti Aminah", "Siti Zara"}, names(owner.Token, ownersQuery([]string{recruiter.ID, sourcer.ID}, "tag", "finance")), "with another filter")
	assert.Equal(t, []string{"Siti Aminah", "Siti Nur", "Siti Zara"}, names(owner.Token, ownersQuery([]string{recruiter.ID, sourcer.ID}, "sort", "name")), "sorted")

	var page api.CandidatePage
	a.request(http.MethodGet, "/v1/candidates"+ownersQuery([]string{recruiter.ID, sourcer.ID}, "limit", "2"), owner.Token, nil).JSON(&page)
	require.Len(t, page.Items, 2)
	a.request(http.MethodGet, "/v1/candidates"+ownersQuery([]string{recruiter.ID, sourcer.ID}, "limit", "2", "cursor", page.NextCursor.MustGet()), owner.Token, nil).JSON(&page)
	require.Len(t, page.Items, 1, "the next page holds only theirs")
	assert.True(t, page.NextCursor.IsNull())

	search := func(token string, body map[string]any) []string {
		t.Helper()
		res := a.request(http.MethodPost, "/v1/candidates/search", token, body)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var found api.CandidateSearchPage
		res.JSON(&found)
		out := []string{}
		for _, h := range found.Items {
			out = append(out, h.Candidate.FullName)
		}
		slices.Sort(out)
		return out
	}
	assert.Equal(t, []string{"Siti Aminah", "Siti Zara"}, search(owner.Token, map[string]any{"owners": []string{recruiter.ID, sourcer.ID}, "tags": []string{"finance"}}),
		"the advanced search too")
	assert.Equal(t, []string{"Siti Zara"}, search(sourcer.Token, map[string]any{"owner": "me", "tags": []string{"finance"}}))
	assert.Equal(t, []string{"Ahmad Faiz", "Siti Hawa"}, search(owner.Token, map[string]any{"owners": []string{"me", "none"}}))

	rows := csvRows(t, a.request(http.MethodPost, "/v1/candidates/export", owner.Token, map[string]any{"format": "csv",
		"search": map[string]any{"owners": []string{recruiter.ID}}}))
	assert.Len(t, rows, 3, "the export keeps the filter: a heading and theirs")
}

// Someone who has left still owns what they added: the Owner filter lists them
// as a former teammate (from /v1/users?former=true) and finds their records.
func TestFormerTeammatesStillOwnTheirRecordsAndCanBeFilteredBy(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleViewer)
	recruiter, viewer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleViewer].Token
	testutil.Current.NewTenant(t, api.RoleOwner) // another company, whose users never show
	a.createCompany(recruiter.Token, map[string]any{"name": "Kedai Runcit Ali"})
	a.createCompany(tenant.Users[api.RoleOwner].Token, map[string]any{"name": "Syarikat Owner"})
	ctx := context.Background()
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE app_user SET active = false WHERE id = $1`, recruiter.ID)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `INSERT INTO app_user (tenant_id, email, name, role, active, invited)
		VALUES ($1, $2, 'Not yet joined', 'recruiter', false, true)`, tenant.ID, "invitee."+tenant.ID+"@agency.test")
	require.NoError(t, err)

	users := func(query string) []string {
		res := a.request(http.MethodGet, "/v1/users"+query, viewer, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var list api.UserList
		res.JSON(&list)
		out := []string{}
		for _, u := range list.Items {
			out = append(out, u.Id)
		}
		return out
	}
	assert.NotContains(t, users(""), recruiter.ID, "the pickers list only who is here")
	assert.Equal(t, []string{recruiter.ID}, users("?former=true"), "only who has left: not an invitee, nor another company's")
	assert.Equal(t, []string{"Kedai Runcit Ali"}, a.companyNames(viewer, ownersQuery([]string{recruiter.ID})),
		"what someone who left owns is found by their name")
}
