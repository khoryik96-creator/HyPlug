package assistant

import (
	"fmt"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

func TestNoExportCuts(t *testing.T) {
	for name, c := range map[string]struct{ answer, gone string }{
		"csv":        {"Here they are:\nname,title,city\nCandidate 1,Accountant,Kuala Lumpur\nCandidate 2,Auditor,Penang\nDone.", "Accountant,Kuala Lumpur"},
		"tsv":        {"Here:\nCandidate 1\tAccountant\tKL\nCandidate 2\tAuditor\tPenang\nCandidate 3\tDriver\tIpoh", "Auditor\tPenang"},
		"pipe table": {"| Who | Title | City |\n|---|---|---|\n| Candidate 1 | Accountant | KL |\n| Candidate 2 | Auditor | Penang |", "| Auditor |"},
		"csv fence":  {"```csv\nwho,title\nCandidate 1,Accountant\n```\nThat is all.", "Candidate 1,Accountant"},
		"json fence": {"```json\n[{\"label\": \"Candidate 1\", \"title\": \"Accountant\"}]\n```", "Accountant"},
		"json array": {"Records:\n[\n  {\"label\": \"Candidate 1\", \"title\": \"Accountant\"},\n  {\"label\": \"Candidate 2\", \"title\": \"Auditor\"}\n]", "Auditor"},
		"xml rows":   {"<row><who>1</who></row>\n<row><who>2</who></row>\n<row><who>3</who></row>\nDone.", "<row>"},
		"data link":  {"Get it [here](data:text/csv;base64,YSxi) now.", "data:"},
		"blob link":  {"Saved as blob:https://hyplug.example/1234 for you.", "blob:"},
		"file link":  {"Open file:///tmp/candidates.csv to see them.", "file:"},
	} {
		got, cut := NoExport(c.answer)
		assert.True(t, cut, name)
		assert.NotContains(t, got, c.gone, name)
		assert.Equal(t, 1, strings.Count(got, ExportNote), name)
		assert.True(t, strings.HasSuffix(got, ExportNote), name)
	}
	got, _ := NoExport("Get it [here](data:text/csv,a,b) now.")
	assert.True(t, strings.HasPrefix(got, "Get it here now."), "a link to data keeps its words only: %q", got)
}

func TestNoExportKeepsChatAnswers(t *testing.T) {
	sixLabels := strings.Repeat("Candidate 1 and Candidate 2 lead on SAP; Candidate 3 and Candidate 4 on audit, Candidate 5 on tax and Candidate 6 on payroll, all with steady tenure. ", 5)
	for name, answer := range map[string]string{
		"skill bullets":    "Candidate 2's skills:\n- Python, SQL, Excel, Power BI\n- Python, SQL, Excel, Power BI\n- Python, SQL, Excel, Power BI\n- Python, SQL, Excel, Power BI",
		"comma bullets":    "- Strong in SAP, Oracle, and month-end close\n- Calm, organised, quick\n- Penang, Kuala Lumpur, or remote",
		"comma sentence":   "She has worked in audit, tax, payroll, treasury, and controlling, in three firms, over nine years.",
		"prose comparison": "Candidate 1 has more audit years, while Candidate 2 knows SAP better.\nFor the Northwind job, Candidate 2 fits better.",
		"boolean string":   "Try this search:\n(\"finance manager\" OR controller) AND (SAP OR Oracle) NOT intern",
		"six labels":       sixLabels,
	} {
		got, cut := NoExport(answer)
		assert.False(t, cut, name)
		assert.Equal(t, answer, got, name)
	}
	got, cut := NoExport("Use this:\n```\n(accountant OR auditor) AND ACCA\n```")
	assert.True(t, cut, "the fence lines go")
	assert.Contains(t, got, "(accountant OR auditor) AND ACCA", "a fenced Boolean string is kept")
	assert.NotContains(t, got, "```")
}

func TestNoExportCapsAt10(t *testing.T) {
	var b strings.Builder
	for i := 1; i <= 14; i++ {
		fmt.Fprintf(&b, "- Candidate %d\n", i)
	}
	got, cut := NoExport(b.String())
	assert.True(t, cut)
	assert.Contains(t, got, "- Candidate 10")
	assert.NotContains(t, got, "- Candidate 11")

	assert.Equal(t, []int{1, 2, 3}, labelsIn("Candidates 1, 2 and 3 fit."))
	got, _ = NoExport("Candidates 1, 2, 3, 4 and 5 fit.\nCandidates 6, 7, 8, 9 and 10 too.\nCandidate 11 maybe.")
	assert.NotContains(t, got, "Candidate 11", "the 11th label is cut")
	assert.Contains(t, got, "Candidates 6, 7, 8, 9 and 10 too.")

	b.Reset()
	for i := 1; i <= 15; i++ {
		fmt.Fprintf(&b, "%d. Finance Manager job number %d\n", i, i)
	}
	b.WriteString("These are the open ones.")
	got, _ = NoExport(b.String())
	assert.Contains(t, got, "10. Finance Manager")
	assert.NotContains(t, got, "11. Finance Manager")
	assert.Contains(t, got, "These are the open ones.", "later prose is kept")
}

func TestNoExportIsIdempotent(t *testing.T) {
	for _, answer := range []string{
		"name,title\nCandidate 1,Accountant\nCandidate 2,Auditor\nCandidate 3,Driver",
		"a,b,c\nx,y,z\n```\nq\n```\nd,e,f\ng,h,i",
		"Nothing to cut here.",
		"- Candidate 1\n- Candidate 2\n" + strings.Repeat("- Candidate 3\n", 12),
	} {
		once, _ := NoExport(answer)
		twice, cut := NoExport(once)
		assert.Equal(t, once, twice, answer)
		assert.False(t, cut, answer)
	}
}

func TestAsksToExport(t *testing.T) {
	for _, q := range []string{"export my candidates to excel", "give me a CSV of all contacts", "download all jobs",
		"list all my candidates with their phones", "put them in a spreadsheet", "show me all my candidates", "list all candidates in a spreadsheet", "eksport semua calon", "muat turun"} {
		assert.True(t, AsksToExport(q), q)
	}
	for _, q := range []string{"does her CV mention Excel?", "is she good at Excel and SQL?", "find candidates for the Export Manager job",
		"download speed of the CV?", "did she download the offer letter?", "who should I chase today?", "what's her notice period?",
		"show me all candidates for the Senior Auditor job", "list all candidates who know SAP", "give me all candidates in Kuala Lumpur"} {
		assert.False(t, AsksToExport(q), q)
	}
}

func TestExportSectionFollowsPermissions(t *testing.T) {
	text := func(role api.Role, perms []api.Permission) string {
		return ExportSection(authz.NewPrincipalWithAccess("t", "u", "e@example.com", "n", role, perms, authz.Scope{})).Text
	}
	owner := text(api.RoleOwner, authz.PermissionsForRole(api.RoleOwner))
	for _, l := range []string{"Candidates", "Jobs", "Companies", "Contacts", "Placements"} {
		assert.Contains(t, owner, "- "+l+" list: Export, their role may use it")
	}
	rec := authz.PermissionsForRole(api.RoleRecruiter)
	recText := text(api.RoleRecruiter, rec)
	for perm, l := range map[api.Permission]string{api.PermissionCandidatesExport: "Candidates", api.PermissionJobsExport: "Jobs",
		api.PermissionCompaniesExport: "Companies", api.PermissionContactsExport: "Contacts", api.PermissionPlacementsExport: "Placements"} {
		may := "may not"
		for _, p := range rec {
			if p == perm {
				may = "may"
			}
		}
		assert.Contains(t, recText, "- "+l+" list: Export, their role "+may+" use it")
	}
	none := text(api.RoleViewer, nil)
	assert.Equal(t, 5, strings.Count(none, "may not use it"))
	for _, s := range []string{owner, recText, none} {
		assert.NotContains(t, s, "http")
		assert.NotContains(t, s, "/#/")
	}
}
