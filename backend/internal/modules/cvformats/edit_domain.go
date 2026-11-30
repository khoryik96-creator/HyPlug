package cvformats

import (
	"encoding/json"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// maxContentBytes bounds an edited CV (CV Studio's structure, as JSON): a long
// CV is a few dozen kilobytes.
const maxContentBytes = 512 * 1024

// The parts of CV Studio's structure its renderer needs, and what each is.
var (
	contentObjects = []string{"candidate"}
	contentLists   = []string{"work_experiences", "education", "certifications", "skills"}
	optionalLists  = []string{"summary_bullets"}
)

// editInput checks an edited CV's shape and size (CV Studio's renderer on the
// AI worker checks the rest) and returns it, and its bullet levels, to keep.
func editInput(in api.StudioCvContentInput) (content, levels []byte, err error) {
	var fields apperr.FieldErrors
	if in.Cv == nil {
		fields.Add("cv", "is required")
		return nil, nil, fields.Err()
	}
	for _, k := range contentObjects {
		if _, ok := in.Cv[k].(map[string]any); !ok {
			fields.Add("cv."+k, "must be an object")
		}
	}
	for _, k := range contentLists {
		if _, ok := in.Cv[k].([]any); !ok {
			fields.Add("cv."+k, "must be a list")
		}
	}
	for _, k := range optionalLists {
		if v, there := in.Cv[k]; there && v != nil {
			if _, ok := v.([]any); !ok {
				fields.Add("cv."+k, "must be a list")
			}
		}
	}
	if err := fields.Err(); err != nil {
		return nil, nil, err
	}
	if content, err = json.Marshal(in.Cv); err != nil {
		return nil, nil, err
	}
	if len(content) > maxContentBytes {
		fields.Add("cv", "is too long for one CV")
		return nil, nil, fields.Err()
	}
	levels, err = json.Marshal(cleanLevels(in.BulletLevels))
	return content, levels, err
}

// cleanLevels keeps one level per bullet (the last given), within the
// renderer's range, matched as CV Studio matches them (lower case, spaces
// collapsed); a bullet at the top level needs none.
func cleanLevels(in []api.StudioCvBulletLevel) []api.StudioCvBulletLevel {
	out := make([]api.StudioCvBulletLevel, 0, len(in))
	at := map[string]int{}
	for _, l := range in {
		text := strings.ToLower(strings.Join(strings.Fields(l.Text), " "))
		level := min(max(l.Level, 0), 8)
		if text == "" {
			continue
		}
		if i, seen := at[text]; seen {
			out[i].Level = level
			continue
		}
		at[text] = len(out)
		out = append(out, api.StudioCvBulletLevel{Text: text, Level: level})
	}
	kept := out[:0]
	for _, l := range out {
		if l.Level > 0 {
			kept = append(kept, l)
		}
	}
	return kept
}
