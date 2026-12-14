// Package currentjob picks the job a candidate has now from a CV's work
// history, the same way wherever a profile's current title and company are
// filled or shown: the employer the industries module identified, else the
// job marked current, else the latest by its dates, else the first listed
// (CVs list the newest first). The web's latestJob (cvSuggestions.ts) does
// the same: keep the two alike.
package currentjob

import "time"

// Job is what the pick looks at: whether a job is current, and its dates
// ("2024", "2024-03", "2024-03-15").
type Job struct {
	Current    bool
	Start, End string
}

// Bound is a date's first moment (or, for an end, its last): "2024" ends
// at the end of 2024. False when it is no date.
func Bound(value string, end bool) (time.Time, bool) {
	layout := "2006-01-02"
	if len(value) == 4 {
		layout = "2006"
	} else if len(value) == 7 {
		layout = "2006-01"
	}
	t, e := time.Parse(layout, value)
	if e != nil {
		return time.Time{}, false
	}
	if end {
		if len(value) == 4 {
			t = t.AddDate(1, 0, 0).Add(-time.Nanosecond)
		} else if len(value) == 7 {
			t = t.AddDate(0, 1, 0).Add(-time.Nanosecond)
		}
	}
	return t, true
}

// Shown is the index of the job a candidate has now; -1 when there is
// none. selected is the employer the industries module identified (-1 for
// none); an oldest-first CV whose latest job names no employer shows that
// job, never the oldest.
func Shown(jobs []Job, selected int) int {
	if selected >= 0 && selected < len(jobs) {
		return selected
	}
	for i, j := range jobs {
		if j.Current {
			return i
		}
	}
	latest := -1
	var at time.Time
	for i, j := range jobs {
		t, ok := Bound(j.End, true)
		if !ok {
			t, ok = Bound(j.Start, false)
		}
		if ok && (latest < 0 || t.After(at)) {
			latest, at = i, t
		}
	}
	if latest >= 0 {
		return latest
	}
	if len(jobs) > 0 {
		return 0
	}
	return -1
}
