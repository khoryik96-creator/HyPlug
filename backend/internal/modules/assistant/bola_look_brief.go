package assistant

// A job's brief as Bola is told of it (1.308.0): the calls with the client
// tagged Job brief that the job uses, and what was written on them.

import (
	"context"
	"fmt"
	"slices"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

const (
	briefsRead = 3   // calls of one job's brief written out, the newest
	briefText  = 900 // characters of one of them
)

// jobBrief says what the client asked for on the calls the job uses as its
// brief; without any, whether there are some to choose from. Nothing for a
// role that reads no notes, or no contacts: they are calls with them.
func (l *looker) jobBrief(ctx context.Context, id string) (string, error) {
	if !l.p.Can(api.PermissionNotesRead) || !l.p.Can(api.PermissionContactsRead) {
		return "", nil
	}
	l.needs[api.PermissionContactsRead] = true
	var tagged api.JobBriefList
	if err := l.get(ctx, api.PermissionNotesRead, "/v1/jobs/"+id+"/briefs", nil, &tagged); err != nil {
		return "", err
	}
	used := slices.DeleteFunc(slices.Clone(tagged.Items), func(c api.JobBriefCall) bool { return !c.Used })
	switch {
	case len(tagged.Items) == 0:
		return "\nJob brief: none.", nil
	case len(used) == 0:
		return fmt.Sprintf("\nJob brief: none chosen. Calls with the client tagged Job brief, to choose from on the job's Job brief tab: %d.", len(tagged.Items)), nil
	}
	shown := used[:min(len(used), briefsRead)]
	texts := make([]string, len(shown))
	for i, c := range shown {
		texts[i] = clipRunes(c.Body, briefText)
	}
	if err := l.meet(ctx, texts...); err != nil {
		return "", err
	}
	out := fmt.Sprintf("\nJob brief, what the client asked for on calls: %d", len(used))
	for i, c := range shown {
		if c.Sensitive {
			l.needs[api.PermissionNotesSensitiveRead] = true
		}
		out += "\n- " + facts("", l.day(c.CreatedAt), "", noteWords[string(c.Kind)], "With", l.person(c.Contact.Id, c.Contact.Name), "By", c.AuthorName) +
			": " + l.line(texts[i], briefText)
	}
	return out + onlyWords("newest", briefsRead, len(used)), nil
}
