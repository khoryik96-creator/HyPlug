package assistant

import (
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

func kept(name, contentType, was string, day int) api.Attachment {
	f := api.Attachment{FileName: name, ContentType: contentType, CreatedAt: time.Date(2026, 3, day, 4, 0, 0, 0, time.UTC), SourceType: nullable.NewNullNullable[string]()}
	if was != "" {
		f.SourceType = nullable.NewNullableWithValue(was)
	}
	return f
}

// Which files a contact, a job or a placement has, not what they are called:
// their names hold a person's or a client's in ways no search finds.
func TestFilesKeptWithARecordAreNamedByTheirKind(t *testing.T) {
	nda, budget := kept("MeiTan-NDA.pdf", "application/pdf", "Agreement", 3), kept("budget_meitan.XLSX", "application/octet-stream", "", 1)
	mei := api.Contact{Id: meiTan, FullName: "Mei Tan", CompanyName: "Contoh Berhad"}
	l := lookerFor(api.RoleOwner, someDoor{mei, api.AttachmentList{Items: []api.Attachment{nda, budget}}})
	got := l.read(t.Context(), "contact | who: Contact 2")
	assert.True(t, strings.HasSuffix(got, "\nFiles on their page: 2: PDF (Agreement) added 3 Mar 2026, Spreadsheet added 1 Mar 2026"), got)
	assert.NotContains(t, strings.ToLower(got), "tan")
	assert.Contains(t, l.needed(), "attachments:read")
	assert.True(t, strings.HasSuffix(lookerFor(api.RoleOwner, someDoor{mei, api.AttachmentList{}}).read(t.Context(), "contact | who: Contact 2"), "\nNo files on their page."))

	job := someDoor{api.JobOrderPage{Items: []api.JobOrderSummary{{Id: "jo_1", Title: "Finance Manager"}}}, api.JobOrder{Id: "jo_1", Title: "Finance Manager"}, api.ApplicationList{}, api.JobBriefList{}, api.JobAdList{}, api.JobRetainer{}}
	jd := api.JdFileList{Items: []api.JdFile{{FileName: "JD Contoh.docx", ContentType: "application/msword", CreatedAt: time.Date(2026, 2, 9, 4, 0, 0, 0, time.UTC)}}}
	for says, door := range map[string]someDoor{
		"\nJob description as a file: 1: Word added 9 Feb 2026\nOther files on its page: 1: PDF (Agreement) added 3 Mar 2026": append(slices.Clone(job), jd, api.AttachmentList{Items: []api.Attachment{nda}}),
		"\nJob description as a file: 1: Word added 9 Feb 2026":                                                               append(slices.Clone(job), jd, api.AttachmentList{}),
		"\nNo files on its page.": append(slices.Clone(job), api.JdFileList{}, api.AttachmentList{}),
	} {
		got := lookerFor(api.RoleOwner, door).read(t.Context(), "job | job: Finance Manager")
		assert.True(t, strings.HasSuffix(got, says), got)
	}

	// A role that sees the records and none of their files is told of neither.
	for line, door := range map[string]someDoor{"contact | who: Contact 2": {mei}, "job | job: Finance Manager": append(slices.Clone(job), api.JdFileList{})} {
		l := lookerFor(api.RoleOwner, door)
		l.p = lacking(api.PermissionAttachmentsRead)
		got := l.read(t.Context(), line)
		assert.Contains(t, got, "Owner: nobody", line)
		assert.NotContains(t, got, "iles on", line)
	}
}

// lacking is an owner without one permission.
func lacking(lacks api.Permission) authz.Principal {
	perms := slices.DeleteFunc(slices.Clone(authz.PermissionsForRole(api.RoleOwner)), func(p api.Permission) bool { return p == lacks })
	return authz.NewPrincipalWithAccess("t", "user_1", "", "Farah Aziz", api.RoleOwner, perms, authz.Scope{})
}

func TestAPlacementsFilesAreToldOfOnlyWithItsPay(t *testing.T) {
	many := make([]api.Attachment, 12)
	for i := range many {
		many[i] = kept("Offer Siti.pdf", "application/pdf", "", 28-i)
	}
	door := someDoor{api.PlacementList{Total: 2, Items: []api.Placement{{Id: "plc_1", CandidateName: "Siti Aisyah"}, {Id: "plc_2", CandidateName: "Arif Rahman"}}},
		api.AttachmentCounts{Items: []api.AttachmentCount{{SubjectId: "plc_1", Files: 12}}}, api.AttachmentList{Items: many}}
	l := lookerFor(api.RoleOwner, door)
	got := l.read(t.Context(), "placements")
	assert.Equal(t, 1, strings.Count(got, "Files kept with it: 12: PDF added 28 Mar 2026, PDF added 27 Mar 2026, "), got)
	assert.Equal(t, 1, strings.Count(got, "PDF added 19 Mar 2026, and 2 older"), got)
	assert.Equal(t, 1, strings.Count(got, "Files kept with it"), "the other has none")
	assert.NotContains(t, got, "Siti")
	assert.Subset(t, l.needed(), []string{"attachments:read", "placements.fees:read", "candidates.compensation:read"})

	for says, lacks := range map[string]api.Permission{
		"Their fees, pay and files are not shown to the recruiter's role.": api.PermissionPlacementsFeesRead,
		" Their files are not shown to the recruiter's role.":              api.PermissionCandidatesCompensationRead,
	} {
		l = lookerFor(api.RoleOwner, door)
		l.p = lacking(lacks)
		got = l.read(t.Context(), "placements")
		assert.Contains(t, got, says)
		assert.NotContains(t, got, "kept with it")
	}
}
