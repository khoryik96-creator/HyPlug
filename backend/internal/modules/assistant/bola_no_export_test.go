package assistant

import (
	"fmt"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// rows are n lines made by row(i), 1-based.
func rows(n int, row func(i int) string) string {
	var b strings.Builder
	for i := 1; i <= n; i++ {
		b.WriteString(row(i) + "\n")
	}
	return b.String()
}

func TestNoExportCutsADumpTo10(t *testing.T) {
	for name, c := range map[string]struct {
		answer     string
		kept, gone string
	}{
		"two-column csv": {"title,client\n" + rows(25, func(i int) string { return fmt.Sprintf("Senior Auditor %d,Northwind Trading Sdn Bhd", i) }),
			"Senior Auditor 9,", "Senior Auditor 10,"},
		"one pipe":       {rows(25, func(i int) string { return fmt.Sprintf("Job %d | Northwind Trading Sdn Bhd", i) }), "Job 10 |", "Job 11 |"},
		"plain lines":    {rows(25, func(i int) string { return fmt.Sprintf("Finance Manager %d", i) }), "Finance Manager 10", "Finance Manager 11"},
		"indented":       {"Your open jobs:\n" + rows(25, func(i int) string { return fmt.Sprintf("  - Job %d", i) }), "  - Job 10", "  - Job 11"},
		"tsv":            {rows(14, func(i int) string { return fmt.Sprintf("Candidate %d\tAccountant\tKL", i) }), "Candidate 10\t", "Candidate 11\t"},
		"pipe table":     {"| Job | Client |\n|---|---|\n" + rows(20, func(i int) string { return fmt.Sprintf("| Job %d | Bluewater Logistics |", i) }), "| Job 8 |", "| Job 9 |"},
		"bullets":        {rows(14, func(i int) string { return fmt.Sprintf("- Candidate %d", i) }), "- Candidate 10", "- Candidate 11"},
		"spaced numbers": {rows(15, func(i int) string { return fmt.Sprintf("%d. Finance Manager job number %d\n", i, i) }) + "These are the open ones.", "10. Finance", "11. Finance"},
		"title: client":  {rows(25, func(i int) string { return fmt.Sprintf("Senior Auditor %c: Northwind Trading Sdn Bhd", 'A'+i) }), "Senior Auditor K:", "Senior Auditor L:"},
		"xml rows":       {rows(12, func(i int) string { return fmt.Sprintf("<row><who>%d</who></row>", i) }), "<who>10<", "<who>11<"},
	} {
		got, cut := NoExport(c.answer)
		assert.True(t, cut, name)
		assert.Contains(t, got, c.kept, name)
		assert.NotContains(t, got, c.gone, name)
		assert.Equal(t, 1, strings.Count(got, ExportNote), name)
		assert.True(t, strings.HasSuffix(got, ExportNote), name)
	}
	got, _ := NoExport(rows(15, func(i int) string { return fmt.Sprintf("%d. Job %d\n", i, i) }) + "These are the open ones.")
	assert.Contains(t, got, "These are the open ones.", "prose after a list is kept")
}

func TestNoExportCutsFilesAndBigBlocks(t *testing.T) {
	for name, c := range map[string]struct{ answer, gone string }{
		"csv fence":   {"```csv\nwho,title\n" + rows(12, func(i int) string { return fmt.Sprintf("Candidate %d,Accountant", i) }) + "```\nThat is all.", "Candidate 1,Accountant"},
		"json array":  {"[" + strings.TrimSuffix(rows(12, func(i int) string { return fmt.Sprintf(`{"job": "Auditor %d"},`, i) }), ",\n") + "]", "Auditor 1\""},
		"pretty json": {"Records:\n[\n" + strings.TrimSuffix(rows(12, func(i int) string { return fmt.Sprintf(`  {"job": "Auditor %d"},`, i) }), ",\n") + "\n]", "Auditor 1\""},
		"data link":   {"Get it [here](data:text/csv;base64,YSxi) now.", "data:"},
		"blob link":   {"Saved as blob:https://hyplug.example/1234 for you.", "blob:"},
		"file link":   {"Open file:///tmp/candidates.csv to see them.", "file:"},
	} {
		got, cut := NoExport(c.answer)
		assert.True(t, cut, name)
		assert.NotContains(t, got, c.gone, name)
		assert.Equal(t, 1, strings.Count(got, ExportNote), name)
	}
	got, _ := NoExport("Here:\n```json\n[" + strings.TrimSuffix(rows(12, func(i int) string { return fmt.Sprintf(`{"job": "Auditor %d"}, `, i) }), ", \n") + "]\n```")
	assert.NotContains(t, got, "```", "a fenced JSON array of 12 goes with its fences: %q", got)
	got, _ = NoExport("Get it [here](data:text/csv,a,b) now.")
	assert.True(t, strings.HasPrefix(got, "Get it here now."), "a link to data keeps its words only: %q", got)
	got, _ = NoExport("That is all.\n```csv\nwho,title\n" + rows(12, func(i int) string { return fmt.Sprintf("Candidate %d,Accountant", i) }) + "```")
	assert.True(t, strings.HasPrefix(got, "That is all.\n\n"), "the whole fenced block goes: %q", got)
}

func TestNoExportKeepsChatAnswers(t *testing.T) {
	sixLabels := strings.Repeat("Candidate 1 and Candidate 2 lead on SAP; Candidate 3 and Candidate 4 on audit, Candidate 5 on tax and Candidate 6 on payroll, all with steady tenure. ", 5)
	nested := ""
	for i := 1; i <= 4; i++ {
		nested += fmt.Sprintf("Candidate %d:\n- audit, IFRS\n- 9 years\n- KL\n", i)
	}
	for name, answer := range map[string]string{
		"comparison":       "Here is how they compare:\nCandidate 1: Python, SQL, Excel\nCandidate 2: Java, Spring, AWS\nCandidate 3: React, Node, CSS\nCandidate 1 fits best.",
		"strengths":        "Strengths: audit, IFRS, team lead\nGaps: no SAP, no Big 4, short tenure\nAsk: notice, pay, relocation",
		"summary":          "Candidate 1 looks strong:\nSkills: SAP, Excel, IFRS\nLanguages: English, Malay, Mandarin\nBased in: Kuala Lumpur, Selangor, Malaysia\nShe fits the role.",
		"address":          "Northwind Trading Sdn Bhd's office:\nLevel 12, Menara Northwind, 8 Jalan Contoh\nBukit Bintang, 55100, Kuala Lumpur\nWilayah Persekutuan, Kuala Lumpur, Malaysia",
		"fenced boolean":   "Use this:\n```\n(accountant OR auditor) AND ACCA\n```",
		"fenced draft":     "A message for Candidate 1:\n```\nHi Dana, thanks for your time today.\nThe Northwind team would like to meet you on Monday at 10am.\nCould you confirm?\n```",
		"skill bullets":    "Candidate 2's skills:\n- Python, SQL, Excel, Power BI\n- Python, SQL, Excel, Power BI\n- Python, SQL, Excel, Power BI",
		"comma sentence":   "She has worked in audit, tax, payroll, treasury, and controlling, in three firms, over nine years.",
		"prose comparison": "Candidate 1 has more audit years, while Candidate 2 knows SAP better.\nFor the Northwind job, Candidate 2 fits better.",
		"six labels":       sixLabels,
		"nested":           nested,
		"long profile": "Candidate 1:\nName: Candidate 1\nTitle: Senior Auditor\nCompany: Northwind Trading Sdn Bhd\nCity: Kuala Lumpur\nYears: nine\nSkills: SAP, IFRS\n" +
			"Education: ACCA\nLanguages: English, Malay\nNotice: one month\nAvailable: March\nFit: strong\nRisks: short tenure at the last firm",
		"paragraphs": strings.TrimSuffix(rows(12, func(i int) string {
			return fmt.Sprintf("Point %d: she led the audit and closed the books on time.\n", i)
		}), "\n"),
		"ten rows": rows(10, func(i int) string { return fmt.Sprintf("Senior Auditor %d,Northwind Trading Sdn Bhd", i) }),
	} {
		got, cut := NoExport(answer)
		assert.False(t, cut, name)
		assert.Equal(t, answer, got, name)
	}
}

func TestNoExportCapsLabelsAt10(t *testing.T) {
	assert.Equal(t, []int{1, 2, 3}, labelsIn("Candidates 1, 2 and 3 fit."))
	got, cut := NoExport("Candidates 1, 2, 3, 4 and 5 fit.\nCandidates 6, 7, 8, 9 and 10 too.\nCandidate 11 maybe.")
	assert.True(t, cut)
	assert.NotContains(t, got, "Candidate 11", "the 11th label is cut")
	assert.Contains(t, got, "Candidates 6, 7, 8, 9 and 10 too.")
}

func TestNoExportIsIdempotent(t *testing.T) {
	for _, answer := range []string{
		"name,title\n" + rows(14, func(i int) string { return fmt.Sprintf("Candidate %d,Accountant", i) }),
		"Use this:\n```\n(accountant OR auditor) AND ACCA\n```",
		"Nothing to cut here.",
		"Jobs:\n" + rows(20, func(i int) string { return fmt.Sprintf("  - Job %d\n    - Northwind", i) }),
	} {
		once, _ := NoExport(answer)
		twice, cut := NoExport(once)
		assert.Equal(t, once, twice, answer)
		assert.False(t, cut, answer)
	}
}

func TestAsksToExport(t *testing.T) {
	for _, q := range []string{"export all my candidates to a CSV", "download my jobs as Excel", "put all contacts in a spreadsheet",
		"export my candidates to excel", "give me a CSV of all contacts", "download all jobs", "put them in a spreadsheet",
		"list all candidates in a spreadsheet", "dump everything", "save my jobs to a file", "eksport semua calon", "muat turun semua calon"} {
		assert.True(t, AsksToExport(q), q)
	}
	for _, q := range []string{"does her CV mention Excel?", "is she good at Excel and SQL?", "find candidates for the Export Manager job",
		"download speed of the CV?", "did she download the offer letter?", "who should I chase today?", "what's her notice period?",
		"show me all candidates for the Senior Auditor job", "list all candidates who know SAP", "give me all candidates in Kuala Lumpur",
		"show me all candidates with SAP experience", "give me all candidates with ACCA", "show me all the candidates I added this week",
		"list all jobs closing this month", "did she reply to all the emails?", "can I export the job ad to LinkedIn?",
		"Find candidates proficient in Google Sheets", "Find a finance analyst experienced in spreadsheet modelling",
		"candidates skilled in spreadsheet analysis", "Has she worked as an Excel trainer?", "show me all my candidates"} {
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
