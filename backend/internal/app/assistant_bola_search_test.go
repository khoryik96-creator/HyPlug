package app_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// bolaSearched is what the app does with a search offer: the Candidates
// page's own search, as the asking user, at most 51 (to say "more than 50").
func (a *testApp) bolaSearched(token string, s *api.AssistantSearch) []string {
	a.t.Helper()
	body := map[string]any{"limit": 51}
	if s.Boolean != nil {
		body["boolean"] = *s.Boolean
	}
	if s.Location != nil {
		body["location"] = *s.Location
	}
	res := a.request(http.MethodPost, "/v1/candidates/search", token, body)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var page api.CandidateSearchPage
	res.JSON(&page)
	ids := make([]string, len(page.Items))
	for i, h := range page.Items {
		ids[i] = h.Candidate.Id
	}
	slices.Sort(ids)
	return ids
}

func sortedIDs(ids ...string) []string {
	slices.Sort(ids)
	return ids
}

// "Find data engineers with Snowflake" (1.250.0): Bola's search offer runs as
// the recruiter, so someone they may not see is never found; nothing is put
// in a folder until they confirm, through the folders endpoints; the folder
// saved to is remembered, so "add Arif Rahman to that folder too" follows it,
// and someone already in it is not added twice.
func TestBolaSearchesAsTheRecruiterAndShortlistsOnlyOnConfirm(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	token := tenant.Users[api.RoleRecruiter].Token
	a.setRole(owner, "recruiter", map[string]any{
		"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false,
	}, http.StatusOK)

	engineer := func(by, first, last string) api.Candidate {
		return a.createCandidate(by, map[string]any{"firstName": first, "lastName": last, "currentTitle": "Data Engineer (Snowflake, dbt)", "currentCompany": "Synthetic Data Co"})
	}
	hidden := engineer(owner, "Bea", "Lim") // the owner's: the recruiter may not see her
	dana := engineer(token, "Dana", "Lim")
	arif := engineer(token, "Arif", "Rahman")
	a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan", "currentTitle": "Accountant"})

	res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "find data engineers with Snowflake"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var asked api.AssistantAnswer
	res.JSON(&asked)
	boolean := `"data engineer" AND snowflake`
	aiConn := aiConnFor(t)
	sent := aiAnswers(t, a, aiConn, asked.Id, api.AssistantAnsweredJob{
		Answer: nullable.NewNullableWithValue("I searched HyPlug for data engineers with Snowflake."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5,
		Actions: &[]api.AssistantProposal{{Kind: api.AssistantActionKindSearch, Text: "Data engineers – Snowflake", Search: &api.AssistantSearch{Boolean: &boolean}}},
	})
	var told string
	for _, s := range sent.Sections {
		told += s.Text
	}
	assert.Contains(t, told, "offer a search of HyPlug's candidates (a DO search line)", "no job named: the AI is told to search instead of asking which job")

	got := a.answers(token, "chat", "me")[0].Actions
	require.Len(t, got, 1)
	offer := got[0]
	require.Equal(t, api.AssistantActionKindSearch, offer.Kind)
	require.NotNil(t, offer.Search)
	assert.Equal(t, boolean, *offer.Search.Boolean)
	assert.Equal(t, "Data engineers – Snowflake", offer.Text)

	// Run as the recruiter: only those they may see. The owner finds Bea too.
	assert.Equal(t, sortedIDs(dana.Id, arif.Id), a.bolaSearched(token, offer.Search))
	assert.Contains(t, a.bolaSearched(owner, offer.Search), hidden.Id)

	// Offered, not done: no folder yet.
	var folders api.FolderList
	a.request(http.MethodGet, "/v1/folders?kind=candidate", token, nil).JSON(&folders)
	assert.Empty(t, folders.Items, "nothing happens without a confirm")

	// Confirmed: the folder is made, the people put in, and the offer marked done with the folder.
	res = a.request(http.MethodPost, "/v1/folders", token, map[string]any{"kind": "candidate", "name": offer.Text})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var folder api.Folder
	res.JSON(&folder)
	res = a.request(http.MethodPost, "/v1/folders/"+folder.Id+"/items", token, map[string]any{"itemIds": []string{dana.Id, arif.Id, hidden.Id}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&folder)
	assert.Equal(t, 2, folder.ItemCount, "never someone they may not see")
	res = a.request(http.MethodPost, "/v1/assistant/answers/"+asked.Id+"/actions/0/done", token, map[string]any{"said": "Saved 2 to Data engineers – Snowflake", "folderId": folder.Id})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var marked api.AssistantAnswer
	res.JSON(&marked)
	require.NotNil(t, marked.Actions[0].FolderId)
	assert.Equal(t, folder.Id, *marked.Actions[0].FolderId, "that folder, for later questions")

	// The audit has the folder change as the folders module writes it, and never the search.
	var entries string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT coalesce(string_agg(action || ' ' || changes::text, ' | '), '') FROM audit_log WHERE tenant_id = $1 AND action IN ('folder.items_added', 'assistant.offer_done', 'assistant.answered', 'assistant.asked')`, tenant.ID).Scan(&entries))
	assert.Contains(t, entries, "folder.items_added")
	assert.Contains(t, entries, `"count": 2`)
	assert.NotContains(t, strings.ToLower(entries), "data engineer", "never the search")

	// "Add Arif Rahman to that folder too": the AI is told what was saved where, and offers it for Arif.
	res = a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "Add Arif Rahman to that folder too"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var again api.AssistantAnswer
	res.JSON(&again)
	arifLabel := ""
	for _, p := range again.People {
		if p.CandidateId == arif.Id {
			arifLabel = p.Label
		}
	}
	require.NotEmpty(t, arifLabel, "Arif is read by name")
	named := "Data engineers – Snowflake"
	sent = aiAnswers(t, a, aiConn, again.Id, api.AssistantAnsweredJob{
		Answer: nullable.NewNullableWithValue("I can add " + arifLabel + " to that folder."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5,
		Actions: &[]api.AssistantProposal{{Kind: api.AssistantActionKindFolder, Label: arifLabel, Folder: &named}},
	})
	told = ""
	for _, s := range sent.Sections {
		told += s.Text
	}
	assert.Contains(t, told, "(Done from this answer: Saved 2 to Data engineers – Snowflake)")
	add := a.answers(token, "chat", "me")[0].Actions
	require.Len(t, add, 1)
	assert.Equal(t, api.AssistantAction{Kind: api.AssistantActionKindFolder, Label: arifLabel, CandidateId: arif.Id, Text: "", Folder: &named}, add[0])

	// He is in it already: the app sees it, and adding him again keeps him once.
	var member api.FolderMemberships
	a.request(http.MethodPost, "/v1/folders/memberships", token, map[string]any{"kind": "candidate", "itemIds": []string{arif.Id}}).JSON(&member)
	require.Len(t, member.Items, 1)
	assert.Equal(t, folder.Id, member.Items[0].FolderId)
	res = a.request(http.MethodPost, "/v1/folders/"+folder.Id+"/items", token, map[string]any{"itemIds": []string{arif.Id}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&folder)
	assert.Equal(t, 2, folder.ItemCount, "already in: counted once")
}

// Only a search or folder offer keeps the folder it saved to; a folder id
// that is no folder id is refused.
func TestOnlyFolderOffersKeepTheirFolder(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "Note that Dana Lim prefers calls after 6pm"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var asked api.AssistantAnswer
	res.JSON(&asked)
	label := ""
	for _, p := range asked.People {
		if p.CandidateId == dana.Id {
			label = p.Label
		}
	}
	require.NotEmpty(t, label)
	aiAnswers(t, a, aiConnFor(t), asked.Id, api.AssistantAnsweredJob{
		Answer: nullable.NewNullableWithValue("I can note it."), Model: nullable.NewNullableWithValue("m"), InputTokens: 1, OutputTokens: 1,
		Actions: &[]api.AssistantProposal{{Kind: api.AssistantActionKindNote, Label: label, Text: "Prefers calls after 6pm."}},
	})
	done := "/v1/assistant/answers/" + asked.Id + "/actions/0/done"
	res = a.request(http.MethodPost, done, token, map[string]any{"said": "Note added", "folderId": "not-a-folder"})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	res = a.request(http.MethodPost, done, token, map[string]any{"said": "Note added", "folderId": "fld_01jbz6w0m0k8q9x2r3s4t5v6w7"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var marked api.AssistantAnswer
	res.JSON(&marked)
	assert.Nil(t, marked.Actions[0].FolderId, "a note keeps no folder")
	assert.Equal(t, "Note added", *marked.Actions[0].Done)
}

// Bola never exports (1.241.0), searches included: a question asking for a
// file of records gets no search offer and is told where HyPlug's Export is.
func TestBolaNeverExportsASearch(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "export all data engineers with Snowflake to a CSV file"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var asked api.AssistantAnswer
	res.JSON(&asked)
	boolean := "snowflake"
	sent := aiAnswers(t, a, aiConnFor(t), asked.Id, api.AssistantAnsweredJob{
		Answer: nullable.NewNullableWithValue("I cannot export records: use Export on the Candidates list."), Model: nullable.NewNullableWithValue("m"), InputTokens: 1, OutputTokens: 1,
		Actions: &[]api.AssistantProposal{{Kind: api.AssistantActionKindSearch, Text: "Data engineers", Search: &api.AssistantSearch{Boolean: &boolean}}},
	})
	titles := []string{}
	for _, s := range sent.Sections {
		titles = append(titles, s.Title)
	}
	assert.Contains(t, titles, "The recruiter asks to take records out of HyPlug")
	got := a.answers(token, "chat", "me")[0]
	assert.Empty(t, got.Actions, "an export question gets no search offer")
}
