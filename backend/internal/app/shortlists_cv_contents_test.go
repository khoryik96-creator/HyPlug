package app_test

// What a CV on a client link gives away besides its pages (1.253.19): what
// the recruiter is told of it, and what the client's copy leaves out.

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// wordWith is a Word file of these parts, by name.
func wordWith(t *testing.T, parts map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	for name, body := range parts {
		f, err := z.Create(name)
		require.NoError(t, err)
		_, err = f.Write([]byte(body))
		require.NoError(t, err)
	}
	require.NoError(t, z.Close())
	return buf.Bytes()
}

// blindElsewhere is a profile another tool made without the name: a Word
// file, with these parts too.
func blindElsewhere(t *testing.T, more map[string]string) []byte {
	parts := map[string]string{"word/document.xml": `<w:document><w:body><w:p><w:r><w:t>Finance Manager</w:t></w:r></w:p></w:body></w:document>`}
	for name, body := range more {
		parts[name] = body
	}
	return wordWith(t, parts)
}

// pdfOf is a small PDF of these objects, the last its properties.
func pdfOf(objects ...string) []byte {
	var b bytes.Buffer
	b.WriteString("%PDF-1.4\n1 0 obj\n<</Type/Catalog>>\nendobj\n")
	for i, o := range objects {
		fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", i+2, o)
	}
	fmt.Fprintf(&b, "trailer\n<</Root 1 0 R/Info %d 0 R>>\n%%%%EOF\n", len(objects)+1)
	return b.Bytes()
}

// readAs has a CV's details read as this email and phone, which its text has.
func (a *testApp) readAs(tenantID, documentID, email, phone string) {
	a.t.Helper()
	none := nullable.NewNullNullable[api.SourcedText]()
	a.aiSays(tenantID, api.JobKindDocumentCvParsed, api.DocumentCvParsedJob{DocumentId: documentID, ErrorMessage: nullable.NewNullNullable[string](),
		Profile: nullable.NewNullableWithValue(api.ParsedProfile{
			Parser: "rules@1", FullName: none, Email: sourced(email, email), Phone: sourced(phone, phone), LinkedinUrl: none, Location: none, Nationality: none,
			ResidenceCountry: none, Industry: none, NoticePeriod: none, Skills: []api.SourcedText{}, Experience: []api.ParsedJob{}, Education: []api.ParsedEducation{},
		})})
}

// Its text, as read when it came in, leaves out a Word file's page footers,
// the address behind "Email me" and words deleted with changes tracked (its
// PDF copy prints them): they are said too.
func TestWhatACVShowsOutsideItsTextIsSaid(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	_, dana, _ := a.danaOnAJob(token)
	const text = "CANDIDATE PROFILE\nFinance Manager\nEmail me"
	for i, c := range []struct {
		say, name string
		data      []byte
		want      api.ClientCvShows
	}{
		{"nothing more", "clean.docx", blindElsewhere(t, nil), api.ClientCvShows{}},
		{"a page footer", "footer.docx", blindElsewhere(t, map[string]string{"word/footer1.xml": `<w:ftr><w:p><w:r><w:t>Dana Lim | 012 – 345 6789</w:t></w:r></w:p></w:ftr>`}),
			api.ClientCvShows{Name: true, Phone: true}},
		{"a link's address", "link.docx", blindElsewhere(t, map[string]string{"word/_rels/document.xml.rels": `<Relationships><Relationship Target="mailto:dana.lim@mail.test"/></Relationships>`}),
			api.ClientCvShows{Email: true}},
		{"deleted words", "deleted.docx", wordWith(t, map[string]string{"word/document.xml": `<w:document><w:body><w:p><w:r><w:t>Finance Manager</w:t></w:r><w:del w:author="x"><w:r><w:delText>Dana Lim, last drawn salary MYR 6,500</w:delText></w:r></w:del></w:p></w:body></w:document>`}),
			api.ClientCvShows{Name: true, Salary: true}},
		{"a PDF's links", "links.pdf", pdfOf(`<</Type/Annot/A<</S/URI/URI(mailto:dana.lim@mail.test)>>>>`, `<</Type/Annot/A<</S/URI/URI(tel:+60123456789)>>>>`, `<</Creator(Word)>>`),
			api.ClientCvShows{Email: true, Phone: true}},
	} {
		source := []string{"formatted", "other"}[i%2] // as many as a candidate keeps of each
		id := a.uploadCV(token, tenant.ID, dana.Id, source, c.name, c.data, text)
		got := offeredCv(t, a.clientCvs(token, dana.Id), id)
		assert.Equal(t, c.want, got.Shows, c.say)
		assert.True(t, got.Checked, c.say)
		assert.Equal(t, !c.want.Name, got.HidesName, c.say)
	}
	// What cannot be looked into is never said to be clean.
	locked := bytes.Replace(pdfOf(`<</Creator(Word)>>`), []byte("/Root 1 0 R"), []byte("/Root 1 0 R/Encrypt 9 0 R"), 1)
	id := a.uploadCV(token, tenant.ID, dana.Id, "other", "locked.pdf", locked, text)
	assert.False(t, offeredCv(t, a.clientCvs(token, dana.Id), id).Checked, "a locked PDF")
	id = a.uploadCV(token, tenant.ID, dana.Id, "other", "gone.pdf", pdfWith("gone"), text)
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE document SET storage_key = storage_key || '-gone' WHERE id = $1`, id)
	require.NoError(t, err)
	list := a.clientCvs(token, dana.Id)
	assert.False(t, offeredCv(t, list, id).Checked, "a file not to be read")
	assert.Len(t, list.Items, 7, "and the others are still offered")
}

// The email and phone of a CV they sent are theirs in every CV of theirs,
// though never put on the profile: in the agency's version of it, too.
func TestContactReadFromTheirOwnCVIsSaidOfEveryCV(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	_, dana, _ := a.danaOnAJob(token)
	doc := func(id string) api.ClientCvShows {
		t.Helper()
		return offeredCv(t, a.clientCvs(token, dana.Id), id).Shows
	}
	const text = "PROFILE\nFinance Manager\nd.lim@other.test\n+60 13-999 8888"
	formatted := a.uploadCV(token, tenant.ID, dana.Id, "formatted", "Agency profile.docx", simpleDocx(t, text), text)
	a.readAs(tenant.ID, formatted, "d.lim@other.test", "+60 13-999 8888")
	assert.Equal(t, api.ClientCvShows{}, doc(formatted), "not known to be theirs: it may be the agency's own")

	own := a.uploadCV(token, tenant.ID, dana.Id, "original", "dana.pdf", pdfWith("own"), "DANA LIM\nd.lim@other.test\n+60 13-999 8888")
	a.readAs(tenant.ID, own, "d.lim@other.test", "+60 13-999 8888")
	assert.Equal(t, api.ClientCvShows{Email: true, Phone: true}, doc(formatted), "their own CV has it")
	assert.Equal(t, api.ClientCvShows{Name: true, Email: true, Phone: true}, doc(own))

	// Their own CV tagged as formatted since still says what is theirs.
	require.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/documents/"+own, token, map[string]any{"source": "formatted"}).Status)
	assert.Equal(t, api.ClientCvShows{Name: true, Email: true, Phone: true}, doc(own))
	assert.Equal(t, api.ClientCvShows{Email: true, Phone: true}, doc(formatted))
}

// A file's own title and author often keep the name a blind CV leaves out (a
// PDF viewer shows them above the pages): the client's copy goes without
// them when the name is hidden, and as it is when it is not.
func TestAHiddenNameIsNotInTheFilesOwnProperties(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	jobID, dana, app := a.danaOnAJob(token)
	word := blindElsewhere(t, map[string]string{"docProps/core.xml": `<cp:coreProperties><dc:title>Dana Lim CV</dc:title><dc:creator>Dana Lim</dc:creator></cp:coreProperties>`})
	pdf := pdfOf(`<</Title(Dana Lim - CV)/Author(Dana Lim)>>`)
	words := func(name string, file []byte) string {
		if name != "blind.docx" {
			return string(file)
		}
		zr, err := zip.NewReader(bytes.NewReader(file), int64(len(file)))
		require.NoError(t, err)
		var all bytes.Buffer
		for _, f := range zr.File {
			r, err := f.Open()
			require.NoError(t, err)
			_, err = all.ReadFrom(r)
			require.NoError(t, err)
		}
		return all.String()
	}
	for name, data := range map[string][]byte{"blind.docx": word, "blind.pdf": pdf} {
		id := a.uploadCV(token, tenant.ID, dana.Id, "formatted", name, data, "CANDIDATE PROFILE\nFinance Manager")
		require.Contains(t, words(name, data), "Dana Lim")
		get := func(hide any) []byte {
			chosen := map[string]any{"applicationId": app.Id, "documentId": id}
			if hide != nil {
				chosen["hideName"] = hide
			}
			created, link := a.makeShortlist(token, jobID, map[string]any{"candidates": []any{chosen}}, http.StatusCreated)
			res := a.clientCV(link, created.Shortlist.Candidates[0].Id)
			require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
			return res.Body
		}
		hidden := words(name, get(nil))
		assert.NotContains(t, hidden, "Dana", "%s: hidden by itself", name)
		assert.Contains(t, hidden, map[string]string{"blind.docx": "Finance Manager", "blind.pdf": "/Catalog"}[name], "the CV itself is all there")
		assert.Equal(t, data, get(false), "%s: the very file, with the name shown", name)
		assert.Equal(t, data, a.fileOf(token, id).Body, "%s: HyPlug's own copy is never changed", name)
	}
}

// Two CVs made one after the other have one name: the recruiter sees on the
// link when the one sent was made.
func TestALinkSaysWhenTheCVOnItWasMade(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	token := tenant.Users[api.RoleAdmin].Token
	jobID, dana, app := a.danaOnAJob(token)
	first := a.uploadCV(token, tenant.ID, dana.Id, "original", "CV.pdf", pdfWith("one"), danaCV)
	second := a.uploadCV(token, tenant.ID, dana.Id, "original", "CV.pdf", pdfWith("two"), danaCV)
	offered := a.clientCvs(token, dana.Id)
	for _, id := range []string{first, second} {
		created, _ := a.makeShortlist(token, jobID, map[string]any{"candidates": []any{map[string]any{"applicationId": app.Id, "documentId": id}}}, http.StatusCreated)
		assert.Equal(t, offeredCv(t, offered, id).CreatedAt, created.Shortlist.Candidates[0].CvCreatedAt.MustGet())
	}
	require.Equal(t, http.StatusCreated, a.bin(token, map[string]any{"kind": "document", "id": second}).Status)
	var list api.ClientShortlistList
	a.request(http.MethodGet, "/v1/jobs/"+jobID+"/client-shortlists", token, nil).JSON(&list)
	require.Len(t, list.Items, 2)
	assert.True(t, list.Items[0].Candidates[0].CvCreatedAt.IsNull(), "gone with the CV")
	assert.False(t, list.Items[1].Candidates[0].CvCreatedAt.IsNull())
}
