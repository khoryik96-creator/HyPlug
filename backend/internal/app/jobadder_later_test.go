package app_test

// What JobAdder sends of people after they were brought into HyPlug
// (bring_later.go): their new notes and CVs reach the candidate they became,
// once each, by the import that brings them. Made-up people and files only.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const (
	dana = `"firstName":"Dana","lastName":"Lim","email":"dana.lim@example.test"`
	arif = `"firstName":"Arif","lastName":"Rahman","email":"arif@example.test"`
)

// noteAbout adds a note about some people, dated ("" for none).
func noteAbout(e *jobaddertest.Export, n int, text, dated string, people ...string) {
	id := fmt.Sprintf("22222222-0000-4000-8000-%012d", n)
	about := make([]string, len(people))
	for i, p := range people {
		about[i] = `{"candidateId":` + p + `}`
	}
	when := ""
	if dated != "" {
		when = `,"createdAt":"` + dated + `T03:00:00Z"`
	}
	e.Note(id, fmt.Sprintf(`{"noteId":%q,"type":"Phone call","text":%q%s,"candidates":[%s]}`, id, text, when, strings.Join(about, ",")), people...)
}

// lastLines are some notes, each by its last line.
func lastLines(notes []api.Note) string {
	out := make([]string, len(notes))
	for i, n := range notes {
		out[i] = n.Body[strings.LastIndex(n.Body, "\n")+1:]
	}
	return strings.Join(out, " | ")
}

// later imports e and says what of it went to people in HyPlug already.
func (a *testApp) later(tenantID string, e *jobaddertest.Export) jobadder.LaterCounts {
	a.t.Helper()
	counts, err := a.importJobAdder(tenantID, e, false)
	require.NoError(a.t, err)
	return counts.Later
}

// inBinNow are a candidate's CVs in the Bin.
func inBinNow(t *testing.T, candidateID string) string {
	t.Helper()
	return adminText(t, `SELECT coalesce(string_agg(file_name, ', ' ORDER BY file_name), '') FROM document WHERE candidate_id = $1 AND binned_at IS NOT NULL`, candidateID)
}

func TestNewNotesAndCVsFromJobAdderReachPeopleInHyPlugAlready(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	ai := newCountingAI(t, a, tenant.ID)
	res := a.request(http.MethodPost, "/v1/webhooks", owner, map[string]any{"url": "https://hooks.example.test/hyplug",
		"events": []string{"candidate.created", "candidate.updated"}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	e := people(dana, arif)
	noteAbout(e, 1, "First call.", "2024-02-01", "1")
	resume(e, "1", "10", "Dana 2023.pdf", "Resume", "2023-05-01")
	first, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	assert.Zero(t, first.Later, "nobody is in HyPlug yet")
	candidate := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	assert.Zero(t, a.later(tenant.ID, e), "what came with her is not given twice")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	hooks := adminText(t, `SELECT count(*)::text FROM webhook_delivery WHERE tenant_id = $1`, tenant.ID)

	noteAbout(e, 2, "Second call.", "2024-08-01", "1")
	e.NoteFile("22222222-0000-4000-8000-000000000002", "31", "scan.pdf", "application/pdf", pdfWith("31"))
	noteAbout(e, 3, "About Arif, still in the archive.", "2024-09-01", "2")
	resume(e, "1", "11", "Dana 2024.pdf", "Resume", "2024-07-15")
	resume(e, "1", "12", "Dana letter.pdf", "CoverLetter", "2024-07-15")
	resume(e, "2", "20", "Arif 2024.pdf", "Resume", "2024-07-15")
	dry, err := a.importJobAdder(tenant.ID, e, true)
	require.NoError(t, err)
	assert.Len(t, a.notesOn(owner, "candidate", candidate), 1, "a dry run gives nothing")
	real, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	assert.Equal(t, real, dry, "and counts what the run does")
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1, CVs: 1}, real.Later)

	notes := a.notesOn(owner, "candidate", candidate)
	require.Equal(t, "Second call. | First call.", lastLines(notes))
	assert.Contains(t, notes[0].Body, "(1 file kept on the JobAdder record)")
	assert.Equal(t, "2024-08-01", notes[0].CreatedAt.UTC().Format("2006-01-02"), "when it was written in JobAdder")
	assert.Equal(t, api.NoteImportedFromJobadder, *notes[0].ImportedFrom)
	assert.Equal(t, [2]string{notes[1].AuthorId, notes[1].AuthorName}, [2]string{notes[0].AuthorId, notes[0].AuthorName}, "brought in by whoever brought her in")
	assert.Equal(t, tenant.Users[api.RoleOwner].ID, notes[0].AuthorId)
	assert.Equal(t, "system", adminText(t, `SELECT actor_id FROM audit_log WHERE tenant_id = $1 AND action = 'note.created' ORDER BY id DESC LIMIT 1`, tenant.ID), "but it was the import that wrote it")
	assert.Equal(t, "Dana 2024.pdf, Dana 2023.pdf", cvsOf(t, a, owner, candidate), "her newest is the one that came now")
	assert.Equal(t, "none", broughtAs(t, tenant.ID, "2"), "nobody new is brought in")

	assert.Zero(t, a.later(tenant.ID, e), "once each")
	assert.Len(t, a.notesOn(owner, "candidate", candidate), 2)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, hooks, adminText(t, `SELECT count(*)::text FROM webhook_delivery WHERE tenant_id = $1`, tenant.ID), "webhooks are not told of an import's")
	ai.work()
	assert.Empty(t, ai.paid, "no paid AI")

	// What the run says it did, and the log: ids and numbers only.
	var summary map[string]map[string]int
	kept := adminText(t, `SELECT jsonb_build_object('later', counts->'later')::text FROM jobadder_import WHERE tenant_id = $1 AND (counts->'later'->>'people')::int > 0`, tenant.ID)
	require.NoError(t, json.Unmarshal([]byte(kept), &summary))
	assert.Equal(t, map[string]int{"people": 1, "filled": 0, "notes": 1, "cvs": 1, "cvsLeft": 0, "inBin": 0, "failed": 0}, summary["later"])
	logged := adminText(t, `SELECT string_agg(entity_id || ' ' || changes::text, ',') FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.brought_more'`, tenant.ID)
	assert.Contains(t, logged, archivePerson(t, tenant.ID, "1"))
	assert.NotContains(t, logged, "Dana")
}

// Someone in the Bin gets nothing there, and is caught up once restored; a
// merged candidate's go to the one kept.
func TestLaterNotesAndCVsWaitForTheBinAndFollowAMerge(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	inBin := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	merged := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	res := a.bin(owner, map[string]any{"kind": "candidate", "id": inBin})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var entry api.BinEntry
	res.JSON(&entry)
	keep := a.createCandidate(owner, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	res = a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", owner, map[string]any{"duplicateId": merged, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	noteAbout(e, 1, "Dana called.", "2024-02-01", "1")
	resume(e, "1", "10", "Dana 2024.pdf", "Resume", "2024-05-01")
	noteAbout(e, 2, "Arif called.", "2024-02-01", "2")
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1, InBin: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Arif called.", lastLines(a.notesOn(owner, "candidate", keep.Id)))
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM note WHERE subject_id = $1`, inBin))

	res = a.request(http.MethodPost, "/v1/bin/"+entry.Id+"/restore", owner, nil)
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1, CVs: 1}, a.later(tenant.ID, e), "restored: caught up")
	assert.Equal(t, "Dana called.", lastLines(a.notesOn(owner, "candidate", inBin)))
	assert.Equal(t, "Dana 2024.pdf", cvsOf(t, a, owner, inBin))
}

// A note about two JobAdder records of one candidate is on them once, also
// when the second record is brought in after the note came.
func TestALaterNoteAboutTwoRecordsOfOnePersonIsCopiedOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	candidate := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId

	both := people(dana, dana)
	noteAbout(both, 1, "About both records.", "2024-02-01", "1", "2")
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1}, a.later(tenant.ID, both))
	second := a.bringIn(owner, archivePerson(t, tenant.ID, "2"))
	assert.Equal(t, candidate, second.CandidateId)
	assert.Zero(t, second.NotesAdded, "on her already")
	noteAbout(both, 2, "About both again.", "2024-03-01", "1", "2")
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1}, a.later(tenant.ID, both))
	assert.Equal(t, "About both again. | About both records.", lastLines(a.notesOn(owner, "candidate", candidate)))
}

// A profile keeps four CVs: a newer one from JobAdder takes the place of
// their oldest from there, never of one a person added or chose as the main one.
// One that is the main CV by itself (the first brought in) goes last, and the
// newer one is the main CV then.
func TestANewerCVFromJobAdderTakesThePlaceOfTheOldestFromThere(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	for i, year := range []int{2017, 2018, 2019, 2020} {
		resume(e, "1", fmt.Sprint(10+i), fmt.Sprintf("Dana %d.pdf", year), "Resume", fmt.Sprintf("%d-05-01", year))
	}
	resume(e, "2", "20", "Arif 2018.pdf", "Resume", "2018-05-01")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	full := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	assert.Equal(t, "Dana 2020.pdf", mainCVOf(t, full), "the newest there is brought in first")
	hers := adminText(t, `SELECT id FROM document WHERE candidate_id = $1 AND file_name = 'Dana 2017.pdf'`, full)
	res := a.request(http.MethodPatch, "/v1/documents/"+hers, owner, map[string]any{"main": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	mixed := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	for i := range 3 {
		res := a.upload("/v1/candidates/"+mixed+"/documents", owner, "original", fmt.Sprintf("added %d.pdf", i), pdfWith(fmt.Sprintf("added %d", i)))
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}

	resume(e, "1", "14", "Dana 2024.pdf", "Resume", "2024-05-01")
	resume(e, "1", "15", "Dana 2016.pdf", "Resume", "2016-05-01") // older than all of hers
	resume(e, "1", "16", "Dana undated.pdf", "Resume", "")        // nothing says it is newer
	e.CandidateFile("1", "17", "2020 again.pdf", "application/pdf", pdfWith("13"), `{"attachmentId":17,"fileName":"2020 again.pdf","type":"Resume","dateCreated":"2023-01-01T00:00:00Z"}`)
	resume(e, "2", "21", "Arif 2024.pdf", "Resume", "2024-05-01")
	resume(e, "2", "22", "Arif 2023.pdf", "Resume", "2023-05-01") // only the one from JobAdder makes room, and it did
	assert.Equal(t, jobadder.LaterCounts{People: 2, CVs: 2, CVsLeft: 3}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana 2018.pdf", inBinNow(t, full), "the oldest, but for the one chosen as main")
	assert.Equal(t, "Dana 2017.pdf, Dana 2019.pdf, Dana 2020.pdf, Dana 2024.pdf",
		adminText(t, `SELECT string_agg(file_name, ', ' ORDER BY file_name) FROM document WHERE candidate_id = $1 AND binned_at IS NULL`, full))
	assert.Equal(t, "Dana 2017.pdf", mainCVOf(t, full))
	assert.Equal(t, "Arif 2018.pdf", inBinNow(t, mixed))
	assert.Equal(t, "Arif 2024.pdf", mainCVOf(t, mixed))
	assert.Equal(t, "Arif 2024.pdf, added 0.pdf, added 1.pdf, added 2.pdf",
		adminText(t, `SELECT string_agg(file_name, ', ' ORDER BY file_name COLLATE "C") FROM document WHERE candidate_id = $1 AND binned_at IS NULL`, mixed))
	entries := a.binList(owner)
	require.Len(t, entries, 2, "and can be restored from the Bin")
	assert.Equal(t, "HyPlug", entries[0].BinnedByName)
	page, _ := a.archivePage(owner, archivePerson(t, tenant.ID, "1"))
	assert.Len(t, page.Files, 8, "all of hers stay on her JobAdder page")
	assert.Zero(t, a.later(tenant.ID, e), "those left out are not offered again")
}

// One person's trouble keeps theirs for the next import, and the others get
// theirs; a file gone from the disk keeps nothing else back, and is given once
// it is there again.
func TestOnePersonsTroubleKeepsOnlyTheirsForTheNextImport(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	troubled := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	other := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	ctx := context.Background()
	rule := "no_later_" + strings.ToLower(troubled[len(troubled)-8:])
	_, err = testutil.Current.Admin.Exec(ctx, fmt.Sprintf(`ALTER TABLE document ADD CONSTRAINT %s CHECK (candidate_id <> '%s') NOT VALID`, rule, troubled))
	require.NoError(t, err)

	noteAbout(e, 1, "Dana called.", "2024-02-01", "1")
	resume(e, "1", "10", "Dana 2024.pdf", "Resume", "2024-05-01")
	noteAbout(e, 2, "Arif called.", "2024-02-01", "2")
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1, Failed: 1}, a.later(tenant.ID, e))
	assert.Empty(t, a.notesOn(owner, "candidate", troubled), "all of theirs or nothing")
	assert.Equal(t, "Arif called.", lastLines(a.notesOn(owner, "candidate", other)))

	_, err = testutil.Current.Admin.Exec(ctx, fmt.Sprintf(`ALTER TABLE document DROP CONSTRAINT %s`, rule))
	require.NoError(t, err)
	back := loseFile(t, tenant.ID, "1")
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1, Failed: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana called.", lastLines(a.notesOn(owner, "candidate", troubled)))
	back()
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana 2024.pdf", cvsOf(t, a, owner, troubled))
	assert.Zero(t, a.later(tenant.ID, e))
}

// The migration on people brought in before it: what the archive had of them
// then is on them; what came since is given by the next import.
func TestPeopleBroughtInBeforeAreGivenOnlyWhatCameSince(t *testing.T) {
	ctx := context.Background()
	name := testutil.Current.Name + "_later"
	_, err := testutil.Current.Admin.Exec(ctx, "CREATE DATABASE "+name)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
	})
	u, err := url.Parse(testutil.Current.AdminURL)
	require.NoError(t, err)
	u.Path = "/" + name
	cfg, err := pgx.ParseConfig(u.String())
	require.NoError(t, err)
	sqlDB := stdlib.OpenDB(*cfg)
	defer func() { _ = sqlDB.Close() }()
	migrations, err := goose.NewProvider(goose.DialectPostgres, sqlDB, db.Migrations())
	require.NoError(t, err)
	version := migrationVersion(t, "jobadder_later_notes_cvs")
	_, err = migrations.UpTo(ctx, version-1)
	require.NoError(t, err)

	insert := func(query string, args ...any) (id string) {
		t.Helper()
		require.NoError(t, sqlDB.QueryRowContext(ctx, query+` RETURNING id`, args...).Scan(&id))
		return id
	}
	tenant := insert(`INSERT INTO tenant (name) VALUES ('Agency')`)
	run := insert(`INSERT INTO jobadder_import (tenant_id, snapshot, source, demo) VALUES ($1, 's', 'x', false)`, tenant)
	candidate := insert(`INSERT INTO candidate (tenant_id, first_name, last_name, created_by) VALUES ($1, 'Dana', 'Lim', 'system')`, tenant)
	const sum = `repeat('0', 63)`
	person := func(jobadderID string, candidateID any) string {
		return insert(`INSERT INTO jobadder_person (tenant_id, jobadder_id, record, record_sha256, first_name, last_name, import_id, candidate_id, brought_at)
			VALUES ($1, $2, '{}', `+sum+` || '0', 'Dana', 'Lim', $3, $4, CASE WHEN $4::text IS NULL THEN NULL ELSE '2026-06-01T00:00:00Z'::timestamptz END)`, tenant, jobadderID, run, candidateID)
	}
	brought, waiting := person("1", candidate), person("2", nil)
	note := func(jobadderID, at string, people ...string) string {
		id := insert(`INSERT INTO jobadder_note (id, tenant_id, jobadder_id, record, record_sha256, import_id, imported_at)
			VALUES (new_id_at('jan', $4::timestamptz), $1, $2, '{}', `+sum+` || '0', $3, now())`, tenant, jobadderID, run, at) // imported_at: changed since
		for _, p := range people {
			_, err := sqlDB.ExecContext(ctx, `INSERT INTO jobadder_note_person (tenant_id, note_id, person_id) VALUES ($1, $2, $3)`, tenant, id, p)
			require.NoError(t, err)
		}
		return id
	}
	before, since := note("n1", "2026-05-01T00:00:00Z", brought, waiting), note("n2", "2026-07-01T00:00:00Z", brought)
	undated, linked := note("n3", "2026-05-02T00:00:00Z", brought), note("n4", "2026-05-03T00:00:00Z", brought) // linked: to her since, about someone else then
	set := func(query string, args ...any) {
		t.Helper()
		_, err := sqlDB.ExecContext(ctx, query, args...)
		require.NoError(t, err)
	}
	set(`UPDATE jobadder_note SET body = 'Called.', noted_at = '2026-04-30T01:00:00Z' WHERE id = $1`, before)
	set(`UPDATE jobadder_note SET body = E'\nHer own words. ' WHERE id = $1`, undated)
	set(`UPDATE jobadder_note SET body = 'About Arif.', noted_at = '2026-04-29T01:00:00Z' WHERE id = $1`, linked)
	// Notes with a subject alone, or nothing, dated after the day they came: copied as of that day.
	subject, empty := note("n6", "2026-05-05T00:00:00Z", brought), note("n7", "2026-05-06T00:00:00Z", brought)
	set(`UPDATE jobadder_note SET subject = ' Follow-up call ', noted_at = '2026-06-20T01:00:00Z' WHERE id = $1`, subject)
	set(`UPDATE jobadder_note SET body = ' ', noted_at = '2026-06-21T01:00:00Z' WHERE id = $1`, empty)
	linkedSubject := note("n8", "2026-05-07T00:00:00Z", brought)
	set(`UPDATE jobadder_note SET subject = 'Arif visited', noted_at = '2026-05-07T01:00:00Z' WHERE id = $1`, linkedSubject)
	copied := func(candidateID, body, at string) (id string) {
		id = insert(`INSERT INTO note (tenant_id, subject_type, subject_id, kind, body, author_id, author_name, imported_from, created_at)
			VALUES ($1, 'candidate', $2, 'general', $3, 'system', 'System', 'jobadder', $4::timestamptz)`, tenant, candidateID, body, at)
		insert(`INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, changes, created_at)
			VALUES ($1, 'system', 'note.created', 'candidate', $2, jsonb_build_object('noteId', $3::text, 'importedFrom', 'jobadder'), '2026-06-01T00:00:00Z')`, tenant, candidateID, id)
		return id
	}
	copied(candidate, "From JobAdder\n\nCalled, and reworded since.", "2026-04-30T01:00:00Z")
	copied(candidate, "From JobAdder\n\nReworded here since.", "2026-06-01T00:00:00Z")
	// Copied before notes kept JobAdder's date (1.196.0): told by its text.
	first := note("n9", "2026-05-08T00:00:00Z", brought)
	set(`UPDATE jobadder_note SET body = 'Among the first.', noted_at = '2025-02-01T01:00:00Z' WHERE id = $1`, first)
	copied(candidate, "From JobAdder · 1 Feb 2025\n\nAmong the first.", "2026-06-01T00:00:00Z")
	copied(candidate, "From JobAdder · Call · 20 Jun 2026\nFollow-up call", "2026-06-01T00:00:00Z")
	copied(candidate, "From JobAdder · 21 Jun 2026", "2026-06-01T00:00:00Z")
	// Someone else, whose copied note was deleted in HyPlug since: it does not come back.
	other := insert(`INSERT INTO candidate (tenant_id, first_name, last_name, created_by) VALUES ($1, 'Arif', 'Rahman', 'system')`, tenant)
	cleaned := person("3", other)
	set(`UPDATE jobadder_person SET brought_at = '2026-06-02T00:00:00Z' WHERE id = $1`, cleaned)
	deleted := note("n5", "2026-05-04T00:00:00Z", cleaned)
	set(`UPDATE jobadder_note SET body = 'Deleted since.', noted_at = '2026-04-28T01:00:00Z' WHERE id = $1`, deleted)
	gone := copied(other, "From JobAdder\n\nDeleted since.", "2026-04-28T01:00:00Z")
	set(`UPDATE audit_log SET created_at = '2026-06-02T00:00:00Z' WHERE changes ->> 'noteId' = $1`, gone)
	set(`DELETE FROM note WHERE id = $1`, gone)
	file := func(name, digit, at, meta string) {
		insert(`INSERT INTO jobadder_file (tenant_id, source_key, person_id, file_name, content_type, size_bytes, sha256, storage_key, meta, import_id, imported_at)
			VALUES ($1, $2, $3, $2, 'application/pdf', 1, `+sum+` || $4::text, 'k/' || $2, $5, $6, $7::timestamptz)`, tenant, name, brought, digit, meta, run, at)
	}
	file("cv", "1", "2026-05-01T00:00:00Z", `{"type":"Resume"}`)
	file("dropped", "5", "2026-05-01T00:00:00Z", `{"type":"Resume"}`)
	file("too many", "2", "2026-05-01T00:00:00Z", `{"type":"Resume"}`)
	file("letter", "3", "2026-05-01T00:00:00Z", `{"type":"CoverLetter"}`)
	file("new cv", "4", "2026-07-01T00:00:00Z", `{"type":"Resume"}`)
	cv := func(name, digit, uploaded string, imported bool) string {
		id := insert(`INSERT INTO document (tenant_id, candidate_id, source, file_name, content_type, size_bytes, sha256, storage_key, created_by, imported)
			VALUES ($1, $2, 'original', $3, 'application/pdf', 1, `+sum+` || $4::text, 'k/doc/' || $3, 'system', $5)`, tenant, candidate, name, digit, imported)
		insert(`INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, created_at) VALUES ($1, 'system', 'document.uploaded', 'document', $2, $3::timestamptz)`, tenant, id, uploaded)
		return id
	}
	document := cv("cv", "1", "2026-06-01T00:00:00Z", false)   // made as she was brought in, before 1.254.15 marked such
	theirs := cv("dropped", "5", "2026-04-01T00:00:00Z", true) // on Import profiles, before

	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	text := func(query string) (s string) {
		t.Helper()
		require.NoError(t, sqlDB.QueryRowContext(ctx, query).Scan(&s))
		return s
	}
	assert.Equal(t, strings.Join([]string{before + " " + brought, undated + " " + brought, deleted + " " + cleaned, subject + " " + brought, empty + " " + brought, first + " " + brought}, ", "),
		text(`SELECT string_agg(note_id || ' ' || person_id, ', ' ORDER BY note_id) FROM jobadder_note_person WHERE live_at IS NOT NULL`))
	assert.Equal(t, strings.Join([]string{linked, linkedSubject, since}, ", "), text(`SELECT string_agg(note_id, ', ' ORDER BY note_id) FROM jobadder_note_person WHERE live_at IS NULL AND person_id = '`+brought+`'`))
	assert.Equal(t, "cv "+document+", dropped "+theirs+", too many none", text(`SELECT string_agg(file_name || ' ' || coalesce(document_id, 'none'), ', ' ORDER BY file_name) FROM jobadder_file WHERE placed_at IS NOT NULL`))
	assert.Equal(t, "cv", text(`SELECT string_agg(file_name, ', ') FROM jobadder_file WHERE made_document`), "only what the archive made gives its place to a newer one")
}
