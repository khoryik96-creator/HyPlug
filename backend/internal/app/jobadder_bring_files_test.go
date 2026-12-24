package app_test

// Which résumés come along when someone is brought in from the JobAdder
// archive, and where they go among the candidate's (1.262.0): the newest, by
// their dates there; what a person added here stays the newest. Made-up
// people and files only.

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// resume adds one of a person's files, named name and dated (none: ""), of
// JobAdder's type.
func resume(e *jobaddertest.Export, person, id, name, kind, dated string) {
	meta := fmt.Sprintf(`{"attachmentId":%s,"fileName":%q,"type":%q`, id, name, kind)
	if dated != "" {
		meta += `,"dateCreated":"` + dated + `T00:00:00Z"`
	}
	e.CandidateFile(person, id, name, "application/pdf", pdfWith(id), meta+"}")
}

// cvsOf are a candidate's CVs, the newest first, as search and the AI pick
// the newest (by id) and as their page lists them (by when added): the same.
func cvsOf(t *testing.T, a *testApp, token, candidateID string) string {
	t.Helper()
	byID := adminText(t, `SELECT coalesce(string_agg(file_name, ', ' ORDER BY id DESC), '') FROM document WHERE candidate_id = $1`, candidateID)
	assert.Equal(t, byID, adminText(t, `SELECT coalesce(string_agg(file_name, ', ' ORDER BY created_at DESC, id DESC), '') FROM document WHERE candidate_id = $1`, candidateID))
	var docs api.DocumentList
	a.request(http.MethodGet, "/v1/candidates/"+candidateID+"/documents", token, nil).JSON(&docs)
	names := make([]string, len(docs.Items))
	for i, d := range docs.Items {
		names[i] = d.FileName
	}
	assert.ElementsMatch(t, strings.Split(byID, ", "), names)
	if len(names) > 0 {
		assert.Equal(t, strings.Split(byID, ", ")[0], names[0], "the one their page opens")
	}
	return byID
}

func TestTheNewestResumesComeAlongAndTheOthersAreCounted(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(100)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(`"firstName":"Dana","lastName":"Lim","email":"dana.lim@example.test"`,
		`"firstName":"Arif","lastName":"Rahman"`, `"firstName":"Farah","lastName":"Aziz"`)
	for i, year := range []int{2012, 2014, 2016, 2018, 2020, 2022, 2024} {
		resume(e, "1", fmt.Sprint(10+i), fmt.Sprintf("Dana Lim CV %d.pdf", year), "Resume", fmt.Sprintf("%d-05-12", year))
	}
	resume(e, "1", "17", "Dana letter 2025.pdf", "CoverLetter", "2025-01-01")
	// Arif's newest is not the first or last by name, one has no date, and one is there twice.
	resume(e, "2", "20", "b newest.pdf", "Resume", "2023-03-01")
	resume(e, "2", "21", "a older.pdf", "Resume", "2019-03-01")
	resume(e, "2", "22", "c undated.pdf", "Resume", "")
	e.CandidateFile("2", "23", "newest again.pdf", "application/pdf", pdfWith("20"), `{"attachmentId":23,"fileName":"newest again.pdf","type":"Resume","dateCreated":"2018-01-01T00:00:00Z"}`)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)

	run := a.bringEveryone(tenant.ID, owner)
	assert.Equal(t, [3]int{3, 7, 3}, [3]int{run.Made, run.FilesAdded, run.ResumesLeft}, "Dana's oldest three stay on her JobAdder page")
	dana := broughtAs(t, tenant.ID, "1")
	assert.Equal(t, "Dana Lim CV 2024.pdf, Dana Lim CV 2022.pdf, Dana Lim CV 2020.pdf, Dana Lim CV 2018.pdf", cvsOf(t, a, owner, dana))
	assert.Equal(t, "2024-05-12", adminText(t, `SELECT to_char(max(created_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD') FROM document WHERE candidate_id = $1`, dana), "as old as it is")
	assert.Equal(t, "b newest.pdf, a older.pdf, c undated.pdf", cvsOf(t, a, owner, broughtAs(t, tenant.ID, "2")))

	// Whose they are is told on their own CV tab: the way to their JobAdder record.
	records := a.archiveList(owner, "candidateId="+dana)
	require.Len(t, records.Items, 1)
	assert.Equal(t, archivePerson(t, tenant.ID, "1"), records.Items[0].Id)
	assert.Equal(t, "Dana Lim", records.Items[0].FullName)
	page, _ := a.archivePage(owner, records.Items[0].Id)
	assert.Len(t, page.Files, 8, "all of hers are there")
	here := a.createCandidate(owner, map[string]any{"firstName": "Mei", "lastName": "Tan"})
	assert.Empty(t, a.archiveList(owner, "candidateId="+here.Id).Items, "not from JobAdder")
}

// Someone here already keeps the CV a person added as their newest: search,
// the AI and formatting read that one.
func TestAnOldResumeJoinedToACandidateIsNotTheirNewest(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	arif := a.createCandidate(recruiter, map[string]any{"firstName": "Arif", "lastName": "Rahman", "email": "arif@example.test"})
	full := a.createCandidate(recruiter, map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "mei@example.test"})
	add := func(candidateID, name string) {
		res := a.upload("/v1/candidates/"+candidateID+"/documents", recruiter, "original", name, pdfWith(name))
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	add(arif.Id, "Arif CV.pdf")
	for i := range 3 {
		add(full.Id, fmt.Sprintf("Mei %d.pdf", i))
	}
	e := people(`"firstName":"Arif","lastName":"Rahman","email":"arif@example.test"`, `"firstName":"Mei","lastName":"Tan","email":"mei@example.test"`)
	resume(e, "1", "10", "resume old.pdf", "Resume", "2011-02-03")
	resume(e, "1", "11", "resume no date.pdf", "Resume", "")
	resume(e, "2", "20", "Mei 2015.pdf", "Resume", "2015-01-01")
	resume(e, "2", "21", "Mei 2021.pdf", "Resume", "2021-01-01")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)

	b := a.bringIn(recruiter, archivePerson(t, tenant.ID, "1"))
	assert.True(t, b.Joined)
	assert.Equal(t, 2, b.FilesAdded)
	assert.Equal(t, "Arif CV.pdf, resume old.pdf, resume no date.pdf", cvsOf(t, a, recruiter, arif.Id))
	b = a.bringIn(recruiter, archivePerson(t, tenant.ID, "2"))
	assert.Equal(t, [2]int{1, 1}, [2]int{b.FilesAdded, b.FilesLeft}, "room for one more on the profile: the newest")
	assert.Equal(t, "Mei 2.pdf, Mei 1.pdf, Mei 0.pdf, Mei 2021.pdf", cvsOf(t, a, recruiter, full.Id))
}
