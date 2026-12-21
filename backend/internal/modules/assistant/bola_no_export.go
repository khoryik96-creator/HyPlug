package assistant

// Bola never exports (1.241.0). It reads any record the asker may see, one
// question at a time, but never takes records out of HyPlug: no file, CSV,
// spreadsheet, table, JSON or download link, and never more than maxListed
// records in one answer. On the question side, a question asking to export is
// told where HyPlug's own Export is (and whether the asker's role may use it)
// and searches for nobody; on the answer side, NoExport guards every chat
// answer before it is saved, whatever the AI returned. Pure functions.

import (
	"regexp"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Kinds of HyPlug records a question may ask to take out.
const recordKinds = `(candidates|contacts|jobs|companies|clients|placements|records|data|lists?)`

// asksToExport needs a plain ask for records as a file or out of HyPlug:
// export or download them, them as a file format, or a dump of everything.
// A skill ("proficient in Google Sheets", "an Excel trainer"), a search for
// "all candidates with SAP" or "export the job ad to LinkedIn" is none: the
// answer guard (NoExport) caps any list at 10 records whatever was asked.
var asksToExport = regexp.MustCompile(`(?i)` + strings.Join([]string{
	`\bexport(ing)?\s+((all|every|my|our|the|these|those|of)\s+){0,3}` + recordKinds + `\b`,
	`\bexport(ing)?\s+(everything|them|them all|it all)\b`,
	`\ban export of\b`,
	`\beksport\s+(semua|calon|data)\b`,
	`\bmuat turun\s+(semua|senarai|calon|data)\b`,
	`\bmail ?merge\b`,
	`\bdownload\s+((all|every|my|our|the whole|the full|of)\s+){1,3}` + recordKinds + `\b`,
	`\bdownload\s+(everything|them all|a list)\b`,
	`\bdump\s+(all|every|everything|my|our|the)\b`,
	// a file format as what the answer is to be: "put all contacts in a spreadsheet"
	`\b(put|save|export|download|send|make|create|generate|turn|convert|compile|copy|dump|format|output|email|list|give|show|get)\b.*\b(in|into|to|as)\s+(an?|one)\s+(csv|tsv|xlsx|excel|spreadsheet|google sheet|json|file)(\s+(file|sheet|spreadsheet|format|document|workbook))?\s*([.?!,;)]|$|\s+(please|pls|for me)\b)`,
	`\b(put|save|export|download|copy|dump|convert|turn|output)\b.*\b(in|into|to|as)\s+(excel|google sheets?)\s*([.?!,;)]|$|\s+(please|pls|for me)\b)`,
	`\b(as|in|into|to)\s+(csv|tsv|xlsx)(\s+(file|format))?\s*([.?!,;)]|$)`,
	`\bas\s+excel(\s+(file|sheet|spreadsheet|format))?\s*([.?!,;)]|$)`,
	`\b(csv|tsv|xlsx|spreadsheet|excel (file|sheet))\s+(of|with)\s+(all|every|my|our|the|them|these|those|` + recordKinds[1:len(recordKinds)-1] + `)\b`,
}, "|"))

// AsksToExport reports a question asking to take records out of HyPlug
// ("export my candidates to Excel", "a CSV of all contacts", "download my
// jobs as Excel"); not one that only mentions Excel, a spreadsheet skill, an
// Export Manager job or a download, nor a search for some or all of them
// ("show me all candidates with SAP experience").
func AsksToExport(question string) bool {
	return asksToExport.MatchString(question)
}

// ExportTitle heads the section on taking records out of HyPlug.
const ExportTitle = "The recruiter asks to take records out of HyPlug"

// ExportSection tells the AI that Bola never exports and where HyPlug's own
// Export is, and whether this recruiter's role may use it.
func ExportSection(p authz.Principal) Section {
	var b strings.Builder
	b.WriteString("Bola never exports HyPlug's records: no file, CSV, spreadsheet, table, JSON or download link, and never more than 10 records listed in one answer. ")
	b.WriteString("Say so plainly. Answer any question in it in a few lines; for a list, give the best few (at most 10) and say where HyPlug lists them all. ")
	b.WriteString("HyPlug's own Export, on each list page:")
	for _, l := range []struct {
		list string
		perm api.Permission
	}{
		{"Candidates", api.PermissionCandidatesExport}, {"Jobs", api.PermissionJobsExport}, {"Companies", api.PermissionCompaniesExport},
		{"Contacts", api.PermissionContactsExport}, {"Placements", api.PermissionPlacementsExport},
	} {
		may := "may not"
		if p.Can(l.perm) {
			may = "may"
		}
		b.WriteString("\n- " + l.list + " list: Export, their role " + may + " use it")
	}
	return Section{Title: ExportTitle, Text: b.String()}
}
