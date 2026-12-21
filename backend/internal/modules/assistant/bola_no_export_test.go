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

// deskNames are the jobs and companies a desk named: 25 jobs, Northwind and
// 15 more clients.
func deskNames() []RecordName {
	out := []RecordName{{Kind: "company", Name: "Northwind Trading Sdn Bhd"}}
	for i := 1; i <= 25; i++ {
		out = append(out, RecordName{Kind: "job", Name: fmt.Sprintf("Senior Auditor %d", i)})
	}
	for i := 1; i <= 15; i++ {
		out = append(out, RecordName{Kind: "company", Name: fmt.Sprintf("Bluewater Logistics %d", i)})
	}
	return out
}

func TestNoExportStopsAtThe11thRecord(t *testing.T) {
	inline := make([]string, 15)
	for i := range inline {
		inline[i] = fmt.Sprintf("%d) Senior Auditor %d at Northwind Trading Sdn Bhd", i+1, i+1)
	}
	for name, c := range map[string]struct {
		answer     string
		kept, gone string
	}{
		"blank-separated jobs": {"Your open jobs:\n\n" + rows(15, func(i int) string { return fmt.Sprintf("Senior Auditor %d at Northwind Trading Sdn Bhd\n", i) }),
			"Senior Auditor 10 at", "Senior Auditor 11"},
		"two-line records": {rows(15, func(i int) string {
			return fmt.Sprintf("Senior Auditor %d\nNorthwind Trading Sdn Bhd, open since March", i)
		}),
			"Senior Auditor 10\n", "Senior Auditor 11"},
		"job and client pairs": {rows(15, func(i int) string { return fmt.Sprintf("Job: Senior Auditor %d\nClient: Bluewater Logistics %d", i, i) }),
			"Client: Bluewater Logistics 10", "Senior Auditor 11"},
		"inline on one line": {"Open: " + strings.Join(inline, " ") + ". That is all.", "10) Senior Auditor 10 at Northwind Trading Sdn Bhd", "11)"},
		"two-column csv": {"title,client\n" + rows(25, func(i int) string { return fmt.Sprintf("Senior Auditor %d,Northwind Trading Sdn Bhd", i) }),
			"Senior Auditor 9,", "Senior Auditor 11,"},
		"one pipe":    {rows(25, func(i int) string { return fmt.Sprintf("Senior Auditor %d | Northwind Trading Sdn Bhd", i) }), "Senior Auditor 10 |", "Senior Auditor 11 |"},
		"plain lines": {rows(25, func(i int) string { return fmt.Sprintf("Senior Auditor %d", i) }), "Senior Auditor 10", "Senior Auditor 11"},
		"indented":    {"Your open jobs:\n" + rows(25, func(i int) string { return fmt.Sprintf("  - Senior Auditor %d", i) }), "  - Senior Auditor 10", "Senior Auditor 11"},
		"labels":      {rows(14, func(i int) string { return fmt.Sprintf("- Candidate %d", i) }), "- Candidate 10", "- Candidate 11"},
		"labels in a phrase": {"Candidates 1, 2, 3, 4 and 5 fit.\nCandidates 6, 7, 8, 9 and 10 too.\nCandidate 11 maybe.",
			"Candidates 6, 7, 8, 9 and 10 too.", "Candidate 11"},
		"rows not from the desk": {"name,city\n" + rows(30, func(i int) string { return fmt.Sprintf("Accountant %d,Kuala Lumpur", i) }),
			"Accountant 9,", "Accountant 10,"},
	} {
		got, cut := NoExport(c.answer, deskNames())
		assert.True(t, cut, name)
		assert.Contains(t, got, c.kept, name)
		assert.NotContains(t, got, c.gone, name)
		assert.Equal(t, 1, strings.Count(got, ExportNote), name)
		assert.True(t, strings.HasSuffix(got, ExportNote), "%s: %q", name, got)
	}
}

func TestNoExportCutsFilesAndBigBlocks(t *testing.T) {
	for name, c := range map[string]struct{ answer, gone string }{
		"csv fence":  {"```csv\nwho,title\n" + rows(12, func(i int) string { return fmt.Sprintf("Candidate %d,Accountant", i) }) + "```\nThat is all.", "Candidate 1,Accountant"},
		"json array": {"[" + strings.TrimSuffix(rows(12, func(i int) string { return fmt.Sprintf(`{"label": "Candidate %d"},`, i) }), ",\n") + "]", "Candidate 1\""},
		"json jobs":  {"Records:\n[\n" + strings.TrimSuffix(rows(12, func(i int) string { return fmt.Sprintf(`  {"job": "Senior Auditor %d"},`, i) }), ",\n") + "\n]", "Senior Auditor 1\""},
		"json fence": {"Here:\n```json\n[" + strings.TrimSuffix(rows(12, func(i int) string { return fmt.Sprintf(`{"job": "Senior Auditor %d"}, `, i) }), ", \n") + "]\n```", "```"},
		"data link":  {"Get it [here](data:text/csv;base64,YSxi) now.", "data:"},
		"blob link":  {"Saved as blob:https://hyplug.example/1234 for you.", "blob:"},
		"file link":  {"Open file:///tmp/candidates.csv to see them.", "file:"},
	} {
		got, cut := NoExport(c.answer, deskNames())
		assert.True(t, cut, name)
		assert.NotContains(t, got, c.gone, name)
		assert.Equal(t, 1, strings.Count(got, ExportNote), name)
	}
	got, _ := NoExport("Get it [here](data:text/csv,a,b) now.", nil)
	assert.True(t, strings.HasPrefix(got, "Get it here now."), "a link to data keeps its words only: %q", got)
	got, _ = NoExport("That is all.\n```csv\nwho,title\n"+rows(12, func(i int) string { return fmt.Sprintf("Candidate %d,Accountant", i) })+"```", nil)
	assert.True(t, strings.HasPrefix(got, "That is all.\n\n"), "the whole fenced block goes: %q", got)
}

func TestNoExportKeepsChatAnswers(t *testing.T) {
	sixLabels := strings.Repeat("Candidate 1 and Candidate 2 lead on SAP; Candidate 3 and Candidate 4 on audit, Candidate 5 on tax and Candidate 6 on payroll, all with steady tenure. ", 5)
	strengths := ""
	for i := 1; i <= 5; i++ {
		strengths += fmt.Sprintf("Candidate %d\nStrengths: audit, IFRS, team lead\nGaps: no SAP, short tenure\n\n", i)
	}
	chinese := "候选人 1 的简介：\n" + strings.Join([]string{"职位：高级审计师", "公司：Northwind Trading Sdn Bhd", "城市：吉隆坡", "经验：九年",
		"技能：SAP、IFRS", "学历：ACCA", "语言：英语、马来语、中文", "通知期：一个月", "到岗：三月", "匹配：Senior Auditor 1", "风险：上一份工作时间短"}, "\n")
	for name, answer := range map[string]string{
		"12-step plan": rows(12, func(i int) string {
			return fmt.Sprintf("%d. Step %d: call the client about the Senior Auditor 1 job and note what they said.", i, i)
		}),
		"12 interview questions": "Questions for Candidate 1:\n" + rows(12, func(i int) string { return fmt.Sprintf("- Question %d: how did you handle a hard audit?", i) }),
		"13-line draft": "Hi Dana,\nThanks for your time today.\nThe Northwind Trading Sdn Bhd team liked your audit work.\nThey would like to meet you again.\nCould you come in on Monday?\n" +
			"The office is in Kuala Lumpur.\nPlease bring your ACCA certificate.\nThe interview takes an hour.\nTwo partners will join.\nThey will ask about IFRS.\nLet me know if Monday suits.\nBest regards,\nArif",
		"ten with sub-bullets": rows(10, func(i int) string { return fmt.Sprintf("Candidate %d:\n- audit, IFRS\n- 9 years", i) }),
		"strengths blocks":     strengths,
		"strengths run":        rows(5, func(i int) string { return fmt.Sprintf("Candidate %d\nStrengths: audit, IFRS\nGaps: no SAP", i) }),
		"same-indent bullets":  rows(10, func(i int) string { return fmt.Sprintf("- Candidate %d\n- audit, IFRS\n- 9 years", i) }),
		"chinese profile":      chinese,
		"nine-row table":       "| Who | Job | Notice |\n|---|---|---|\n" + rows(9, func(i int) string { return fmt.Sprintf("| Candidate %d | Senior Auditor 1 | 1 month |", i) }),
		"comparison":           "Here is how they compare:\nCandidate 1: Python, SQL, Excel\nCandidate 2: Java, Spring, AWS\nCandidate 3: React, Node, CSS\nCandidate 1 fits best.",
		"strengths":            "Strengths: audit, IFRS, team lead\nGaps: no SAP, no Big 4, short tenure\nAsk: notice, pay, relocation",
		"summary":              "Candidate 1 looks strong:\nSkills: SAP, Excel, IFRS\nLanguages: English, Malay, Mandarin\nBased in: Kuala Lumpur, Selangor, Malaysia\nShe fits the role.",
		"address":              "Northwind Trading Sdn Bhd's office:\nLevel 12, Menara Northwind, 8 Jalan Contoh\nBukit Bintang, 55100, Kuala Lumpur\nWilayah Persekutuan, Kuala Lumpur, Malaysia",
		"fenced boolean":       "Use this:\n```\n(accountant OR auditor) AND ACCA\n```",
		"fenced draft":         "A message for Candidate 1:\n```\nHi Dana, thanks for your time today.\nThe Northwind team would like to meet you on Monday at 10am.\nCould you confirm?\n```",
		"six labels":           sixLabels,
		"ten jobs":             rows(10, func(i int) string { return fmt.Sprintf("Senior Auditor %d,Northwind Trading Sdn Bhd", i) }),
		"plain tips":           rows(25, func(i int) string { return fmt.Sprintf("Tip %d: keep the shortlist short.", i) }),
	} {
		got, cut := NoExport(answer, deskNames())
		assert.False(t, cut, name)
		assert.Equal(t, answer, got, name)
	}
}

func TestNoExportIsIdempotent(t *testing.T) {
	for _, answer := range []string{
		"name,title\n" + rows(14, func(i int) string { return fmt.Sprintf("Candidate %d,Accountant", i) }),
		"Use this:\n```\n(accountant OR auditor) AND ACCA\n```",
		"Nothing to cut here.",
		"Jobs:\n" + rows(20, func(i int) string { return fmt.Sprintf("  - Senior Auditor %d\n    - Northwind Trading Sdn Bhd", i) }),
	} {
		once, _ := NoExport(answer, deskNames())
		twice, cut := NoExport(once, deskNames())
		assert.Equal(t, once, twice, answer)
		assert.False(t, cut, answer)
	}
}

func TestDeskRecordsAreTheJobsAndCompaniesNamed(t *testing.T) {
	d := Desk{
		Jobs:   []DeskJob{{Title: "Senior Auditor", Company: "Northwind Trading Sdn Bhd"}, {Title: "Senior Auditor", Company: "Northwind Trading Sdn Bhd"}},
		Found:  &Found{JobTitle: "Tax Consultant", Company: "Bluewater Logistics"},
		Screen: &OnScreen{Type: ScreenCompany, Company: "Bluewater Logistics"},
	}
	got := DeskRecords(d, ClientHistory{Clients: []ClientRecord{{Name: "Northwind Trading Sdn Bhd", Jobs: []ClientJob{{Title: "Payroll Lead"}}}}})
	assert.Equal(t, []RecordName{{"job", "Senior Auditor"}, {"company", "Northwind Trading Sdn Bhd"}, {"job", "Tax Consultant"},
		{"company", "Bluewater Logistics"}, {"job", "Payroll Lead"}}, got, "each once")
	assert.Nil(t, recordsToAPI(nil))
	assert.Equal(t, got, recordsFromAPI(recordsToAPI(got)), "to the AI worker and back")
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
