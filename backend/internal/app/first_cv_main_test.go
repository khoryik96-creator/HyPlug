package app_test

// The first CV of a profile is its main CV by itself (1.303.0): shown first
// and opened by default. A later one changes nothing, what a person chose
// stays, and what is no CV of theirs gives way to the first they sent.
// Made-up files only.

import (
	"context"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// adds uploads a file saying its own name, in place of those named.
func (a *testApp) adds(token, candidateID, source, name string, replaced ...string) api.Document {
	a.t.Helper()
	res := a.upload("/v1/candidates/"+candidateID+"/documents", token, source, name, docxSaying(a.t, candidateID+" "+name), replaced...)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var d api.Document
	res.JSON(&d)
	return d
}

func (a *testApp) tags(token, documentID string, body map[string]any) {
	a.t.Helper()
	res := a.request(http.MethodPatch, "/v1/documents/"+documentID, token, body)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
}

// mainCVOf is the file name of a candidate's main CV ("": none).
func mainCVOf(t *testing.T, candidateID string) string {
	t.Helper()
	return adminText(t, `SELECT coalesce(string_agg(file_name, ', '), '') FROM document WHERE candidate_id = $1 AND is_main`, candidateID)
}

func TestTheFirstCVOfAProfileIsItsMainCV(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	aina := a.createCandidate(token, map[string]any{"firstName": "Aina"})
	assert.False(t, a.adds(token, aina.Id, "formatted", "Aina, by the agency.docx").Main, "a formatted CV is not theirs")
	a.referenceNote(token, aina.Id, "A referee.pdf", minimalPDF, nil)
	assert.Empty(t, mainCVOf(t, aina.Id), "nor is a reference file")
	first := a.adds(token, aina.Id, "original", "Aina.docx")
	assert.True(t, first.Main, "the first of their own")
	assert.True(t, a.getDocument(token, first.Id).Main)
	second := a.adds(token, aina.Id, "original", "Aina 2026.docx")
	assert.False(t, second.Main, "one that comes later changes nothing")
	assert.Equal(t, "Aina.docx", mainCVOf(t, aina.Id))
	assert.Equal(t, true, auditChanges(t, first.Id, "document.uploaded")[0]["main"], "and it is in the audit log")
	assert.NotContains(t, auditChanges(t, second.Id, "document.uploaded")[0], "main")

	// A person who takes the mark off is not put right by the next CV.
	a.tags(token, first.Id, map[string]any{"main": false})
	a.adds(token, aina.Id, "jobstreet", "Aina JobStreet.docx")
	assert.Empty(t, mainCVOf(t, aina.Id))
}

// LinkedIn's PDF of a profile, a file tagged Other and a formatted CV that
// was uploaded as their own are the main CV only until the candidate's own
// comes; never one a person made the main CV.
func TestWhatIsNoCVOfTheirsGivesWayToTheFirstTheySent(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	for _, tc := range []struct {
		name, source string
		tagged       []map[string]any // what a person does with it after
		stays        bool
	}{
		{name: "LinkedIn's PDF", source: "linkedin"},
		{name: "another file", source: "other"},
		{name: "a formatted CV uploaded as theirs", source: "original", tagged: []map[string]any{{"source": "formatted"}}},
		{name: "LinkedIn's PDF, chosen", source: "linkedin", tagged: []map[string]any{{"main": true}}, stays: true},
		{name: "a formatted CV, chosen", source: "formatted", tagged: []map[string]any{{"main": true}}, stays: true},
		{name: "their own", source: "jobstreet", stays: true},
	} {
		c := a.createCandidate(token, map[string]any{"firstName": "Arif"})
		first := a.adds(token, c.Id, tc.source, "first.docx")
		for _, body := range tc.tagged {
			a.tags(token, first.Id, body)
		}
		require.Equal(t, "first.docx", mainCVOf(t, c.Id), tc.name)
		a.adds(token, c.Id, "linkedin", "LinkedIn.docx")
		assert.Equal(t, "first.docx", mainCVOf(t, c.Id), "%s: nothing gives way to LinkedIn's", tc.name)
		sent := a.adds(token, c.Id, "original", "Arif.docx")
		assert.Equal(t, !tc.stays, sent.Main, tc.name)
		a.adds(token, c.Id, "original", "Arif 2026.docx")
		if tc.stays {
			assert.Equal(t, "first.docx", mainCVOf(t, c.Id), tc.name)
		} else {
			assert.Equal(t, "Arif.docx", mainCVOf(t, c.Id), "%s: the first they sent, not the next", tc.name)
		}
	}
}

// A CV uploaded in place of the main one is the main CV; in place of another it is not.
func TestACVInPlaceOfTheMainOneIsTheMainCV(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Mei"})
	main := a.adds(token, c.Id, "original", "1.docx")
	other := a.adds(token, c.Id, "original", "2.docx")
	a.adds(token, c.Id, "original", "3.docx")
	a.adds(token, c.Id, "original", "4.docx")
	assert.False(t, a.adds(token, c.Id, "original", "5.docx", other.Id).Main)
	assert.Equal(t, "1.docx", mainCVOf(t, c.Id))
	assert.True(t, a.adds(token, c.Id, "linkedin", "6.docx", main.Id).Main, "whatever it is")
	assert.Equal(t, "6.docx", mainCVOf(t, c.Id))
}

// The only CV of a profile, back from the Bin, is its main CV again; beside another it is not.
func TestTheOnlyCVBackFromTheBinIsTheMainCVAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	admin := testutil.Current.NewTenant(t, api.RoleAdmin).Users[api.RoleAdmin].Token
	c := a.createCandidate(admin, map[string]any{"firstName": "Siti"})
	backFromTheBin := func(id string) {
		res := a.request(http.MethodPost, "/v1/bin/"+a.binEntryOf(admin, id).Id+"/restore", admin, nil)
		require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	}
	binned := func(id string) {
		require.Equal(t, http.StatusCreated, a.bin(admin, map[string]any{"kind": "document", "id": id}).Status)
	}
	cv := a.adds(admin, c.Id, "original", "Siti.docx")
	binned(cv.Id)
	assert.Empty(t, mainCVOf(t, c.Id))
	backFromTheBin(cv.Id)
	assert.Equal(t, "Siti.docx", mainCVOf(t, c.Id))
	assert.Equal(t, "back from the Bin", auditChanges(t, cv.Id, "document.tagged")[0]["why"])

	a.adds(admin, c.Id, "original", "Siti 2026.docx")
	binned(cv.Id)
	require.Equal(t, "Siti 2026.docx", mainCVOf(t, c.Id), "the only one left")
	backFromTheBin(cv.Id)
	assert.Equal(t, "Siti 2026.docx", mainCVOf(t, c.Id), "it is not taken from that one again")

	// Theirs comes before LinkedIn's, also from the Bin.
	other := a.createCandidate(admin, map[string]any{"firstName": "Ravi"})
	theirs := a.adds(admin, other.Id, "original", "Ravi.docx")
	binned(theirs.Id)
	a.adds(admin, other.Id, "linkedin", "Ravi LinkedIn.docx")
	require.Equal(t, "Ravi LinkedIn.docx", mainCVOf(t, other.Id))
	backFromTheBin(theirs.Id)
	assert.Equal(t, "Ravi.docx", mainCVOf(t, other.Id))
}

// The main CV gone (to the Bin, deleted, or no CV of theirs after all), the
// one CV of their own that is left is it by itself; with several, a person
// chooses, and the newest is shown until then.
func TestTheOneCVLeftIsTheMainCV(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	admin := testutil.Current.NewTenant(t, api.RoleAdmin).Users[api.RoleAdmin].Token
	with := func(sources ...string) (string, []api.Document) {
		c := a.createCandidate(admin, map[string]any{"firstName": "Farah"})
		var docs []api.Document
		for i, source := range sources {
			docs = append(docs, a.adds(admin, c.Id, source, source+" "+string(rune('0'+i))))
		}
		return c.Id, docs
	}
	binned := func(d api.Document) {
		require.Equal(t, http.StatusCreated, a.bin(admin, map[string]any{"kind": "document", "id": d.Id}).Status)
	}

	// The wrong file first, then the right one.
	id, docs := with("original", "original", "formatted")
	binned(docs[0])
	assert.Equal(t, "original 1", mainCVOf(t, id))
	assert.Equal(t, "the only CV left", auditChanges(t, docs[1].Id, "document.tagged")[0]["why"])
	id, docs = with("original", "original", "jobstreet")
	binned(docs[0])
	assert.Empty(t, mainCVOf(t, id), "two left: a person chooses")
	binned(docs[1])
	assert.Equal(t, "jobstreet 2", mainCVOf(t, id), "of several without one, the only one left in the end")
	id, docs = with("original", "original", "original")
	binned(docs[2])
	assert.Equal(t, "original 0", mainCVOf(t, id), "it was one already")
	id, docs = with("original", "formatted")
	binned(docs[0])
	assert.Empty(t, mainCVOf(t, id), "a formatted CV never is by itself")
	id, docs = with("original", "formatted")
	a.tags(admin, docs[0].Id, map[string]any{"main": false})
	binned(docs[1])
	assert.Empty(t, mainCVOf(t, id), "nothing of theirs is less: it stays as a person left it")

	// A formatted CV uploaded as theirs, tagged as what it is after their own came.
	id, docs = with("original", "original")
	res := a.request(http.MethodPatch, "/v1/documents/"+docs[0].Id, admin, map[string]any{"source": "formatted"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var tagged api.Document
	res.JSON(&tagged)
	assert.False(t, tagged.Main, "and the answer says so")
	assert.Equal(t, "original 1", mainCVOf(t, id))
	id, docs = with("original", "original", "original")
	a.tags(admin, docs[0].Id, map[string]any{"source": "formatted"})
	assert.Empty(t, mainCVOf(t, id), "two of theirs are left")
	id, docs = with("original", "original")
	a.tags(admin, docs[0].Id, map[string]any{"main": true})
	a.tags(admin, docs[0].Id, map[string]any{"source": "formatted"})
	assert.Equal(t, "original 0", mainCVOf(t, id), "a person chose it")
	id, docs = with("formatted")
	a.tags(admin, docs[0].Id, map[string]any{"source": "original"})
	assert.Equal(t, "formatted 0", mainCVOf(t, id), "theirs after all, and their first")
	id, docs = with("formatted")
	a.tags(admin, docs[0].Id, map[string]any{"main": true})
	a.tags(admin, docs[0].Id, map[string]any{"source": "other"})
	a.adds(admin, id, "original", "sent")
	assert.Equal(t, "formatted 0", mainCVOf(t, id), "a person's choice stays one")

	// A formatted CV a person made the main one: deleted, replaced, edited.
	id, docs = with("original", "formatted")
	a.tags(admin, docs[1].Id, map[string]any{"main": true})
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/documents/"+docs[1].Id, admin, nil).Status)
	assert.Equal(t, "original 0", mainCVOf(t, id))
	id, docs = with("original", "formatted", "formatted", "formatted")
	a.tags(admin, docs[1].Id, map[string]any{"main": true})
	assert.False(t, a.adds(admin, id, "formatted", "another", docs[1].Id).Main)
	assert.Equal(t, "original 0", mainCVOf(t, id))
}

// A duplicate merged into a profile without a CV of its own brings its main
// CV along; else the kept one's stays. An undone merge gives each theirs back.
func TestTheMainCVOfTwoProfilesMerged(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleAdmin).Users[api.RoleAdmin].Token
	for n, tc := range []struct {
		name          string
		kept, theirs  []string // sources, the first uploaded first
		unmarked      string   // the main CV by itself, taken off by a person before the merge
		merged        string
		chosenBetween string // made the main CV before the merge is undone
		binnedBetween string
		keptAfter     string
		theirsAfter   string
	}{
		{name: "none kept", theirs: []string{"original", "original"}, merged: "theirs 0", theirsAfter: "theirs 0"},
		{name: "each their own", kept: []string{"original"}, theirs: []string{"original"}, merged: "kept 0", keptAfter: "kept 0", theirsAfter: "theirs 0"},
		{name: "only LinkedIn's kept", kept: []string{"linkedin"}, theirs: []string{"original"}, merged: "theirs 0", keptAfter: "kept 0", theirsAfter: "theirs 0"},
		{name: "only LinkedIn's comes", kept: []string{"original"}, theirs: []string{"linkedin"}, merged: "kept 0", keptAfter: "kept 0", theirsAfter: "theirs 0"},
		{name: "another of theirs chosen since", kept: []string{"original"}, theirs: []string{"original", "original"}, merged: "kept 0",
			chosenBetween: "theirs 1", keptAfter: "kept 0", theirsAfter: "theirs 1"},
		{name: "another of the kept one's chosen since", kept: []string{"original", "original"}, theirs: []string{"original"}, merged: "kept 0",
			chosenBetween: "kept 1", keptAfter: "kept 1", theirsAfter: "theirs 0"},
		{name: "the kept one's gone since", kept: []string{"original", "original"}, theirs: []string{"original"}, merged: "kept 0",
			binnedBetween: "kept 0", keptAfter: "kept 1", theirsAfter: "theirs 0"},
		{name: "theirs gone since", kept: []string{"original"}, theirs: []string{"original", "original"}, merged: "kept 0",
			binnedBetween: "theirs 0", keptAfter: "kept 0", theirsAfter: "theirs 1"},
		{name: "none on purpose", kept: []string{"original"}, theirs: []string{"original"}, unmarked: "kept 0", theirsAfter: "theirs 0"},
	} {
		ids := map[string]string{}
		with := func(who string, sources []string) api.Candidate {
			c := a.createCandidate(token, map[string]any{"firstName": "Hafiz", "email": who + string(rune('a'+n)) + "@example.test"})
			for i, source := range sources {
				name := who + " " + string(rune('0'+i))
				ids[name] = a.adds(token, c.Id, source, name).Id
			}
			return c
		}
		keep, dup := with("kept", tc.kept), with("theirs", tc.theirs)
		if tc.unmarked != "" {
			a.tags(token, ids[tc.unmarked], map[string]any{"main": false})
		}
		res := a.mergeInto(token, keep, dup.Id)
		require.Equal(t, http.StatusOK, res.Status, "%s: %s", tc.name, res.Body)
		assert.Equal(t, tc.merged, mainCVOf(t, keep.Id), tc.name)
		if tc.chosenBetween != "" {
			a.tags(token, ids[tc.chosenBetween], map[string]any{"main": true})
		}
		if tc.binnedBetween != "" {
			require.Equal(t, http.StatusCreated, a.bin(token, map[string]any{"kind": "document", "id": ids[tc.binnedBetween]}).Status, tc.name)
		}
		res = a.undoMerge(token, adminText(t, `SELECT id FROM candidate_merge WHERE duplicate_id = $1`, dup.Id))
		require.Equal(t, http.StatusOK, res.Status, "%s: %s", tc.name, res.Body)
		assert.Equal(t, tc.keptAfter, mainCVOf(t, keep.Id), "%s: undone, the kept one", tc.name)
		assert.Equal(t, tc.theirsAfter, mainCVOf(t, dup.Id), "%s: undone, the duplicate", tc.name)
	}
}

// The profiles there were before get the same where there is nothing to
// choose: the migration's own statement, for one company.
func TestTheOnlyCVOfAProfileFromBeforeBecomesItsMainCV(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	with := func(sources ...string) string {
		c := a.createCandidate(admin, map[string]any{"firstName": "Dana"})
		for i, source := range sources {
			a.adds(admin, c.Id, source, source+" "+string(rune('0'+i)))
		}
		return c.Id
	}
	one, several := with("formatted", "original"), with("original", "original")
	a.referenceNote(admin, one, "A referee.pdf", minimalPDF, nil)
	formatted, chosen, none := with("formatted"), with("original", "formatted"), with()
	binned := with("original", "original")
	require.Equal(t, http.StatusCreated, a.bin(admin, map[string]any{"kind": "document",
		"id": adminText(t, `SELECT id FROM document WHERE candidate_id = $1 AND file_name = 'original 0'`, binned)}).Status)

	raw, err := os.ReadFile("../../db/migrations/00384_first_cv_main.sql")
	require.NoError(t, err)
	up, _, _ := strings.Cut(string(raw), "-- +goose Down")
	statement := up[strings.Index(up, "UPDATE document"):]
	ctx := context.Background()
	owner := authz.NewPrincipal(tenant.ID, tenant.Users[api.RoleAdmin].ID, "", "", api.RoleAdmin)
	require.NoError(t, database.InTx(ctx, testutil.Current.App, owner, func(tx pgx.Tx) error {
		// As they were: none marked, but for one a person chose.
		if _, err := tx.Exec(ctx, `UPDATE document SET is_main = false, main_auto = false, updated_at = '2026-01-01'`); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE document SET is_main = true WHERE candidate_id = $1 AND source = 'formatted'`, chosen); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, statement)
		return err
	}))
	assert.Equal(t, "original 1", mainCVOf(t, one), "their only one")
	assert.Equal(t, "original 1", mainCVOf(t, binned), "the only one in use")
	assert.Empty(t, mainCVOf(t, several), "a person chooses")
	assert.Empty(t, mainCVOf(t, formatted))
	assert.Empty(t, mainCVOf(t, none))
	assert.Equal(t, "formatted 1", mainCVOf(t, chosen), "a person chose")
	assert.Equal(t, "2|2026-01-01", adminText(t, `SELECT count(*) || '|' || min(updated_at)::date FROM document WHERE tenant_id = $1 AND main_auto`, tenant.ID))
}
