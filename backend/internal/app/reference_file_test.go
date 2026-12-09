package app_test

import (
	"bytes"
	"context"
	"io/fs"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A reference check recorded from a file the referee sent (1.158.0): the file
// is kept on the candidate's CV and files as a reference file, never a CV,
// and its note counts once as a call, as a typed reference check does.

// recordReference posts a reference check from a file (fields left empty are left out).
func (a *testApp) recordReference(token, candidateID, fileName string, data []byte, fields map[string]string) *response {
	a.t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	if candidateID != "" {
		require.NoError(a.t, w.WriteField("candidateId", candidateID))
	}
	for k, v := range fields {
		require.NoError(a.t, w.WriteField(k, v))
	}
	if fileName != "" {
		part, err := w.CreateFormFile("file", fileName)
		require.NoError(a.t, err)
		_, err = part.Write(data)
		require.NoError(a.t, err)
	}
	require.NoError(a.t, w.Close())
	return a.request(http.MethodPost, "/v1/notes/reference-file", token, &buf, "Content-Type", w.FormDataContentType())
}

// referenceNote records one and returns its note.
func (a *testApp) referenceNote(token, candidateID, fileName string, data []byte, fields map[string]string) api.Note {
	a.t.Helper()
	res := a.recordReference(token, candidateID, fileName, data, fields)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var n api.Note
	res.JSON(&n)
	return n
}

func (a *testApp) candidateNotes(token, candidateID string) api.NoteList {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+candidateID, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.NoteList
	res.JSON(&list)
	return list
}

func (a *testApp) candidateDocs(token, candidateID, query string) []api.Document {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/candidates/"+candidateID+"/documents"+query, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.DocumentList
	res.JSON(&list)
	return list.Items
}

// storedFiles counts the files kept on disk for a company.
func storedFiles(t *testing.T, tenantID string) int {
	t.Helper()
	n := 0
	err := filepath.WalkDir(filepath.Join(filesDir, tenantID), func(_ string, d fs.DirEntry, err error) error {
		if err == nil && d.Type().IsRegular() {
			n++
		}
		return err
	})
	if !os.IsNotExist(err) {
		require.NoError(t, err)
	}
	return n
}

func TestAReferenceCheckFromAFileIsOneSensitiveCallWithItsFileOnCVAndFiles(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})

	note := a.referenceNote(token, c.Id, "Reference from Tan Mei Ling.pdf", minimalPDF, map[string]string{
		"refereeName": "  Tan Mei Ling ", "refereeRole": "Former finance manager, Contoh Berhad", "note": "Strong on month-end close.",
	})
	assert.Equal(t, api.NoteKind("reference"), note.Kind)
	assert.True(t, note.Sensitive, "kept as a sensitive note")
	assert.Equal(t, tenant.Users[api.RoleRecruiter].ID, note.AuthorId, "written by the user, now")
	assert.WithinDuration(t, time.Now(), note.CreatedAt, time.Minute)
	assert.Equal(t, "Referee: Tan Mei Ling, Former finance manager, Contoh Berhad\n\nStrong on month-end close.", note.Body)
	require.NotNil(t, note.File)
	assert.Equal(t, "Reference from Tan Mei Ling.pdf", note.File.FileName)
	assert.True(t, note.File.Available)

	notes := a.candidateNotes(token, c.Id)
	require.Len(t, notes.Items, 1, "one note: the reference check")
	require.NotNil(t, notes.Items[0].File)
	assert.Equal(t, note.File.DocumentId, notes.Items[0].File.DocumentId)

	// Its words edited (1.156.0): the note as it is now still shows its file.
	edited := a.mustEdit(token, note, map[string]any{"body": "Referee: Tan Mei Ling, Former finance manager, Contoh Berhad\n\nStrong on month-end close; would rehire."})
	require.NotNil(t, edited.File, "PATCH answers with the note as GET has it")
	assert.Equal(t, note.File.DocumentId, edited.File.DocumentId)
	assert.True(t, edited.File.Available)
	note = edited

	// On CV and files as a reference file; not among the candidate's CVs.
	assert.Empty(t, a.candidateDocs(token, c.Id, ""), "CV pickers never see it")
	docs := a.candidateDocs(token, c.Id, "?references=true")
	require.Len(t, docs, 1)
	assert.Equal(t, api.DocumentSource("reference"), docs[0].Source)
	assert.Equal(t, note.File.DocumentId, docs[0].Id)
	file := a.request(http.MethodGet, "/v1/documents/"+docs[0].Id+"/file", token, nil)
	require.Equal(t, http.StatusOK, file.Status)
	assert.Equal(t, minimalPDF, file.Body)

	// Counted once as a call, as a typed reference check is.
	today := "?day=" + time.Now().In(a.deps.Config.TimeZone).Format(time.DateOnly)
	week := a.activity(token, today)
	require.Len(t, week.Rows, 1)
	assert.Equal(t, 1, week.Rows[0].Done.Calls)

	// The audit holds ids only: never the note's words or the file's name.
	var named int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM audit_log WHERE tenant_id = $1
		AND (strpos(changes::text, 'Tan Mei Ling') > 0 OR strpos(changes::text, 'month-end') > 0)`, tenant.ID).Scan(&named))
	assert.Zero(t, named)
	var logged int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM audit_log WHERE tenant_id = $1
		AND action IN ('note.created', 'document.uploaded')`, tenant.ID).Scan(&logged))
	assert.Equal(t, 2, logged, "the note and the file are each recorded")

	// Someone who may not read sensitive notes sees neither, the database refusing the file.
	sourcer := tenant.Users[api.RoleSourcer].Token
	theirs := a.candidateNotes(sourcer, c.Id)
	assert.Empty(t, theirs.Items)
	assert.Equal(t, 1, theirs.HiddenSensitive)
	assert.Empty(t, a.candidateDocs(sourcer, c.Id, "?references=true"), "not on their CV and files")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/documents/"+docs[0].Id, sourcer, nil).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/documents/"+docs[0].Id+"/file", sourcer, nil).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodDelete, "/v1/documents/"+docs[0].Id, sourcer, nil).Status)
	res := a.recordReference(sourcer, c.Id, "letter.pdf", minimalPDF, nil)
	assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/documents/"+docs[0].Id+"/file", other, nil).Status)
}

func TestAReferenceFileIsNeverTakenForACV(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Kamal"})
	text := []byte("Farid Kamal\nfarid.kamal@mail.test\nHe was a Zirconiumwright of note at Contoh Berhad.")
	note := a.referenceNote(token, c.Id, "reference.txt", text, nil)
	assert.Equal(t, "Reference check from the file the referee sent.", note.Body)
	id := note.File.DocumentId

	// Its text is read (to show it), never its details.
	res := a.request(http.MethodGet, "/v1/documents/"+id, token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	assert.Equal(t, api.DocumentStatusExtracted, doc.Status)
	assert.True(t, doc.ParseStatus.IsNull(), "not parsed")
	var parseJobs int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM job
		WHERE kind = 'document.parse_cv' AND payload->>'documentId' = $1`, id).Scan(&parseJobs))
	assert.Zero(t, parseJobs, "never sent to the CV reader")
	res = a.request(http.MethodPost, "/v1/documents/"+id+"/parse", token, nil)
	assert.Equal(t, api.ErrorCodeDOCUMENTNOTACV, res.Error().Error.Code)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	res = a.request(http.MethodGet, "/v1/candidates/"+c.Id, token, nil)
	var after api.Candidate
	res.JSON(&after)
	assert.True(t, after.Email.IsNull() || !after.Email.IsSpecified(), "the candidate's details are not read from it")

	// Not searched as a CV's words; a CV with the same words is.
	search := func() []string {
		res := a.request(http.MethodPost, "/v1/candidates/search", token, map[string]any{"boolean": "Zirconiumwright"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var page api.CandidateSearchPage
		res.JSON(&page)
		var ids []string
		for _, i := range page.Items {
			ids = append(ids, i.Candidate.Id)
		}
		return ids
	}
	assert.Empty(t, search())
	withCV := a.createCandidate(token, map[string]any{"firstName": "Lim", "lastName": "Wei"})
	require.Equal(t, http.StatusCreated, a.upload("/v1/candidates/"+withCV.Id+"/documents", token, "original", "cv.txt", text).Status)
	assert.Equal(t, []string{withCV.Id}, search())

	// Not offered, formatted, sent or searched for leads as a CV.
	res = a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/studio-cvs", token, map[string]any{"documentId": id})
	assert.Equal(t, api.ErrorCodeDOCUMENTNOTACV, res.Error().Error.Code, "CV Studio: %s", res.Body)
	res = a.request(http.MethodPost, "/v1/lead-finder/runs", token, map[string]any{"candidateId": c.Id, "documentId": id,
		"countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}, "targetRole": "Accountant"})
	assert.Equal(t, api.ErrorCodeDOCUMENTNOTACV, res.Error().Error.Code, "Lead finder: %s", res.Body)
	res = a.request(http.MethodPost, "/v1/emails", token, map[string]any{"to": []string{"hr@client.test"}, "subject": "CV",
		"bodyHtml": "<p>CV</p>", "candidateId": c.Id, "cvs": []map[string]any{{"documentId": id}}})
	assert.Equal(t, api.ErrorCodeDOCUMENTNOTACV, res.Error().Error.Code, "email: %s", res.Body)
	res = a.upload("/v1/candidates/"+c.Id+"/documents", token, "reference", "letter.pdf", minimalPDF)
	assert.Equal(t, http.StatusBadRequest, res.Status, "recorded with its reference check only")

	// It takes no CV's slot: the candidate may still keep four CVs.
	for i := range 4 {
		res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv"+string(rune('a'+i))+".txt", []byte("Farid Kamal CV version "+string(rune('a'+i))))
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
}

func TestDeletingAReferenceCheckOrItsFile(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	token, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Nurul", "lastName": "Hidayah"})

	// Deleting the reference check deletes its file.
	first := a.referenceNote(token, c.Id, "letter.pdf", minimalPDF, nil)
	require.Equal(t, 1, storedFiles(t, tenant.ID))
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+first.Id, token, nil).Status)
	assert.Zero(t, storedFiles(t, tenant.ID), "its stored file goes too")
	assert.Empty(t, a.candidateDocs(token, c.Id, "?references=true"))
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/documents/"+first.File.DocumentId+"/file", token, nil).Status)

	// Deleting the file keeps the reference check: its file shows as removed.
	second := a.referenceNote(token, c.Id, "form.pdf", minimalPDF, nil)
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/documents/"+second.File.DocumentId, token, nil).Status)
	notes := a.candidateNotes(token, c.Id)
	require.Len(t, notes.Items, 1)
	require.NotNil(t, notes.Items[0].File)
	assert.False(t, notes.Items[0].File.Available)
	assert.Equal(t, "form.pdf", notes.Items[0].File.FileName)
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+second.Id, token, nil).Status, "and it can still be deleted")

	// Moved to the Bin, it shows as removed too.
	third := a.referenceNote(token, c.Id, "email.pdf", minimalPDF, nil)
	res := a.request(http.MethodPost, "/v1/bin", owner, map[string]any{"kind": "document", "id": third.File.DocumentId})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	notes = a.candidateNotes(token, c.Id)
	require.Len(t, notes.Items, 1)
	assert.False(t, notes.Items[0].File.Available)

	// The Bin does not name it by its file (often the referee's name): those
	// who manage the Bin may not read sensitive notes.
	entry := a.binEntryOf(owner, third.File.DocumentId)
	require.NotNil(t, entry)
	assert.Equal(t, "Reference file", entry.Label)

	// Deleting the reference check then takes its file out of the Bin too:
	// it can never be restored without its check.
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+third.Id, token, nil).Status)
	assert.Zero(t, storedFiles(t, tenant.ID), "its stored file goes")
	assert.Nil(t, a.binEntryOf(owner, third.File.DocumentId), "out of the Bin")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodPost, "/v1/bin/"+entry.Id+"/restore", owner, nil).Status)
	assert.Empty(t, a.candidateDocs(owner, c.Id, "?references=true"))
}

// A copy of a candidate's data made by someone who may not see reference
// files says it leaves them out, as it does sensitive notes; for one who may,
// they are in it.
func TestACopyOfACandidatesDataSaysWhichReferenceFilesItLeavesOut(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	c := a.createCandidate(owner, map[string]any{"firstName": "Hafiz", "lastName": "Rahim"})
	a.referenceNote(owner, c.Id, "Reference - Lim.txt", []byte("Hafiz led the audit well."), nil)

	copyBy := func(token string) api.CandidateDataExport {
		res := a.request(http.MethodGet, "/v1/candidates/"+c.Id+"/data-export", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var e api.CandidateDataExport
		res.JSON(&e)
		return e
	}
	assert.Empty(t, copyBy(admin).NotIncluded)
	a.setRole(owner, "admin", map[string]any{"version": 0, "candidateScope": "all", "jobCandidates": true,
		"permissions": without(authz.PermissionsForRole(api.RoleAdmin), api.PermissionNotesSensitiveRead)}, http.StatusOK)
	assert.Contains(t, copyBy(admin).NotIncluded, "1 reference file(s) from referees: you may not see them.")
	assert.Contains(t, copyBy(admin).NotIncluded, "1 sensitive note(s): you may not see them.")
}

// binEntryOf is the Bin's entry for a record (nil when it is not there).
func (a *testApp) binEntryOf(token, recordID string) *api.BinEntry {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/bin", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.BinList
	res.JSON(&list)
	for _, e := range list.Items {
		if e.RecordId == recordID {
			return &e
		}
	}
	return nil
}

func TestAReferenceCheckFromAFileIsAllOrNothing(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Aina", "lastName": "Rahman"})

	res := a.recordReference(token, c.Id, "reference.exe", []byte("MZ not a document"), nil)
	assert.Equal(t, http.StatusUnsupportedMediaType, res.Status, "%s", res.Body)
	res = a.recordReference(token, "cand_01jbz6w0m0k8q9x2r3s4t5v6w7", "letter.pdf", minimalPDF, nil)
	assert.Equal(t, http.StatusNotFound, res.Status, "%s", res.Body)
	res = a.recordReference(token, c.Id, "", nil, nil)
	assert.Equal(t, http.StatusBadRequest, res.Status, "a file is needed")
	res = a.recordReference(token, c.Id, "letter.pdf", minimalPDF, map[string]string{"refereeName": string(bytes.Repeat([]byte("a"), 201))})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	// A note as long as the contract allows, with a referee: refused on the
	// note before the file is stored (not on a body the form does not have).
	res = a.recordReference(token, c.Id, "letter.pdf", minimalPDF, map[string]string{
		"refereeName": string(bytes.Repeat([]byte("a"), 200)), "note": string(bytes.Repeat([]byte("n"), 9900))})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), `"field":"note"`)

	// Failing once the file is stored (here its link to the note cannot be
	// written): the stored file is removed with the rest.
	a.modules.Notes.KeepReferenceFilesWith(unlinkableReferenceFiles{a.modules.Documents})
	res = a.recordReference(token, c.Id, "letter.pdf", minimalPDF, nil)
	assert.Equal(t, http.StatusInternalServerError, res.Status, "%s", res.Body)
	a.modules.Notes.KeepReferenceFilesWith(a.modules.Documents)

	assert.Empty(t, a.candidateNotes(token, c.Id).Items, "nothing recorded")
	assert.Empty(t, a.candidateDocs(token, c.Id, "?references=true"), "no file kept")
	var stored int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM document WHERE tenant_id = $1`, tenant.ID).Scan(&stored))
	assert.Zero(t, stored)
	assert.Zero(t, storedFiles(t, tenant.ID), "no file left on disk")
}

// unlinkableReferenceFiles stores reference files as the documents module
// does, then gives the note an id that cannot be linked to it: a failure
// after the file is stored.
type unlinkableReferenceFiles struct{ *documents.Module }

func (f unlinkableReferenceFiles) AddReference(ctx context.Context, tx pgx.Tx, tenantID, actorID, candidateID, fileName, contentType string, read *api.DocumentTextExtractedJob, data []byte) (string, string, func(), error) {
	_, name, undo, err := f.Module.AddReference(ctx, tx, tenantID, actorID, candidateID, fileName, contentType, read, data)
	return "not a document id", name, undo, err
}
