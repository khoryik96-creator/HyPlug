package assistant

// The files kept with a contact, a job or a placement (1.304.0), as Bola is
// told of them (1.306.1): what they are and the day they were added, not what
// they are called, since a file's name often holds a person's or a client's.

import (
	"cmp"
	"context"
	"fmt"
	"net/url"
	"path"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
)

// filesListed is how many files of one record are told of, the newest first.
const filesListed = 10

// contactFiles says which files a contact's page has.
func (l *looker) contactFiles(ctx context.Context, id string) (string, error) {
	if !l.p.Can(api.PermissionAttachmentsRead) {
		return "", nil
	}
	kept, err := l.keptWith(ctx, api.AttachmentSubjectTypeContact, id)
	if err != nil {
		return "", err
	}
	if kept == "" {
		return "\nNo files on their page.", nil
	}
	return "\nFiles on their page: " + kept, nil
}

// jobFiles says which files a job's page has: the job descriptions uploaded
// for it, and the others.
func (l *looker) jobFiles(ctx context.Context, id string) (string, error) {
	var jds api.JdFileList
	if err := l.get(ctx, api.PermissionJobsRead, "/v1/jobs/"+id+"/jd-files", nil, &jds); err != nil {
		return "", err
	}
	out := ""
	if len(jds.Items) > 0 {
		said := make([]string, 0, len(jds.Items))
		for _, f := range jds.Items {
			said = append(said, fileType(f.ContentType, f.FileName)+" added "+l.day(f.CreatedAt))
		}
		out = "\nJob description as a file: " + filesSaid(said)
	}
	if !l.p.Can(api.PermissionAttachmentsRead) {
		return out, nil
	}
	kept, err := l.keptWith(ctx, api.AttachmentSubjectTypeJob, id)
	switch {
	case err != nil:
		return "", err
	case kept != "":
		out += "\nOther files on its page: " + kept
	case out == "":
		out = "\nNo files on its page."
	}
	return out, nil
}

// seesPlacementFiles is what a placement's files take beside seeing it: they
// show its pay.
func (l *looker) seesPlacementFiles() bool {
	return l.p.Can(api.PermissionAttachmentsRead) && l.p.Can(api.PermissionPlacementsFeesRead) && l.p.Can(api.PermissionCandidatesCompensationRead)
}

// placementFiles are the files kept with these placements, by their id: none
// for one that has none.
func (l *looker) placementFiles(ctx context.Context, shown []api.Placement) (map[string]string, error) {
	out := map[string]string{}
	if len(shown) == 0 || !l.seesPlacementFiles() {
		return out, nil
	}
	var counts api.AttachmentCounts
	if err := l.get(ctx, api.PermissionAttachmentsRead, "/v1/attachments/placement-counts", nil, &counts); err != nil {
		return nil, err
	}
	has := map[string]bool{}
	for _, c := range counts.Items {
		has[c.SubjectId] = c.Files > 0
	}
	for _, p := range shown {
		if !has[p.Id] {
			continue
		}
		kept, err := l.keptWith(ctx, api.AttachmentSubjectTypePlacement, p.Id)
		if err != nil {
			return nil, err
		}
		l.needs[api.PermissionPlacementsFeesRead], l.needs[api.PermissionCandidatesCompensationRead] = true, true
		out[p.Id] = kept
	}
	return out, nil
}

// keptWith are a record's files in words: "2: PDF (Offer letter) added 3 Mar
// 2026, Picture added 1 Mar 2026"; "" when it has none.
func (l *looker) keptWith(ctx context.Context, kind api.AttachmentSubjectType, id string) (string, error) {
	var on api.AttachmentList
	if err := l.get(ctx, api.PermissionAttachmentsRead, "/v1/attachments", url.Values{"subjectType": {string(kind)}, "subjectId": {id}}, &on); err != nil {
		return "", err
	}
	as := make([]string, len(on.Items))
	for i, f := range on.Items {
		as[i] = given(f.SourceType) // JobAdder's word for it, which its users may have written themselves
	}
	if err := l.meet(ctx, as...); err != nil {
		return "", err
	}
	said := make([]string, len(on.Items))
	for i, f := range on.Items {
		said[i] = fileType(f.ContentType, f.FileName)
		if was := l.line(as[i], 60); was != "" {
			said[i] += " (" + was + ")"
		}
		said[i] += " added " + l.day(f.CreatedAt)
	}
	return filesSaid(said), nil
}

func filesSaid(said []string) string {
	if len(said) == 0 {
		return ""
	}
	out := fmt.Sprintf("%d: %s", len(said), strings.Join(said[:min(len(said), filesListed)], ", "))
	if more := len(said) - filesListed; more > 0 {
		out += fmt.Sprintf(", and %d older", more)
	}
	return out
}

// otherTypes are files of a type HyPlug does not read, which an import may
// bring: the ending of their name tells.
var otherTypes = map[string]string{
	".xls": "Spreadsheet", ".xlsx": "Spreadsheet", ".csv": "Spreadsheet", ".ppt": "Presentation", ".pptx": "Presentation", ".msg": "Saved email", ".eml": "Saved email",
}

// fileType is what a file is, in a word.
func fileType(contentType, name string) string {
	return cmp.Or(otherTypes[strings.ToLower(path.Ext(name))], filekind.Short(contentType))
}
