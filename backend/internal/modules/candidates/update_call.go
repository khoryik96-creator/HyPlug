package candidates

// Update calls with a candidate (1.257.0): recorded as a screening call is,
// with the notice period and the salary, but a part left empty was not said
// on the call, so the profile keeps what it has: nothing is ever emptied.

import (
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// The kinds of a call kept on a candidate (screening_call.kind), which are
// their notes' kinds too.
const (
	CallScreening = "screening"
	CallUpdate    = "update_call"
)

// saidOnly is an update call without the parts left empty on it.
func (in Screening) saidOnly() Screening {
	if in.Patch.NoticePeriod.Value == nil {
		in.Patch.NoticePeriod.Set = false
	}
	if in.Salary == nil {
		return in
	}
	s := *in.Salary
	if strings.TrimSpace(deref(s.SalaryNotes.Value)) == "" {
		s.SalaryNotes = Change[*string]{}
	}
	in.Salary = &s
	if s.Current == nil && s.Expected == nil && !s.SalaryNotes.Set {
		in.Salary = nil
	}
	return in
}

// notOnAnUpdateCall refuses what only a screening call takes, so that nothing
// sent is dropped unseen.
func notOnAnUpdateCall(in Screening) apperr.FieldErrors {
	var errs apperr.FieldErrors
	for _, f := range []struct {
		name string
		sent bool
	}{
		{"industrySelections", in.Patch.IndustrySelections != nil}, {"nationality", in.Patch.Nationality.Set},
		{"workAuthorization", in.Patch.WorkAuthorization.Set}, {"availability", in.Patch.Availability.Set}, {"source", in.Source != nil},
	} {
		if f.sent {
			errs.Add(f.name, "is asked on a screening call, not on an update call")
		}
	}
	return errs
}

// currentAs reports whether the current salary given is the one there. Given
// without the wording it was worked out from, only its figure is compared:
// the wording there stays with it.
func currentAs(there, given *SalaryAmount) bool {
	g := *given
	if there != nil && deref(g.Description) == "" {
		g.Description = there.Description
	}
	return sameAmount(there, &g)
}

// expectedAs is currentAs for the expected salary.
func expectedAs(there, given *SalaryRange) bool {
	g := *given
	if there != nil && deref(g.Description) == "" {
		g.Description = there.Description
	}
	return sameRange(there, &g)
}

// over puts the salary given on an update call over the one the profile has
// (nil: none), each part on its own; nil when that changes nothing.
func (s *SalaryInput) over(now *Compensation) *SalaryInput {
	if s == nil {
		return nil
	}
	if now == nil {
		now = &Compensation{}
	}
	out := SalaryInput{ExpectedVersion: s.ExpectedVersion, Current: now.Current, Expected: now.Expected}
	changed := false
	if s.Current != nil && !currentAs(now.Current, s.Current) {
		out.Current, changed = s.Current, true
	}
	if s.Expected != nil && !expectedAs(now.Expected, s.Expected) {
		out.Expected, changed = s.Expected, true
	}
	if s.SalaryNotes.Set && deref(s.SalaryNotes.Value) != deref(now.SalaryNotes) {
		out.SalaryNotes, changed = s.SalaryNotes, true
	}
	if !changed {
		return nil
	}
	return &out
}

// givenOf keeps of a salary only the parts given on an update call: what is
// kept with the call is what was said on it.
func (s *SalaryInput) givenOf(c Compensation) *Compensation {
	if s.Current == nil {
		c.Current = nil
	}
	if s.Expected == nil {
		c.Expected = nil
	}
	if !s.SalaryNotes.Set {
		c.SalaryNotes = nil
	}
	return &c
}

// saidAgain reports whether each part of the salary sent again with an update
// call is the one kept with the call, or what the profile has now: a form
// brought back after a reload starts from that.
func saidAgain(kept *api.ScreeningSalarySnapshot, now *Compensation, sent SalaryInput) bool {
	var k, n Compensation
	if kept != nil {
		k = fromSnapshot(*kept)
	}
	if now != nil {
		n = *now
	}
	return (sent.Current == nil || currentAs(k.Current, sent.Current) || currentAs(n.Current, sent.Current)) &&
		(sent.Expected == nil || expectedAs(k.Expected, sent.Expected) || expectedAs(n.Expected, sent.Expected)) &&
		(!sent.SalaryNotes.Set || slices.Contains([]string{deref(k.SalaryNotes), deref(n.SalaryNotes)}, deref(sent.SalaryNotes.Value)))
}

// What an update call did with the notice period or the salary.
type said int

const (
	notSaid    said = iota
	saidAsIs        // it is what the profile had
	saidNew         // the profile has it now
	saidBefore      // a later call set the salary, which stays
)

// updateCallNote is the note of an update call written without words: what
// was said on it, never a value, or that the whole call is kept beside it
// (recorded) when that is all ("" when nothing was said).
func updateCallNote(notice, salary said, recorded bool) string {
	var lines []string
	for _, l := range []struct {
		what  said
		start string
	}{{saidNew, "Updated on the call: "}, {saidAsIs, "Still the same on the call: "}, {saidBefore, "Given on the call, but a later call's stays on the profile: "}} {
		var parts []string
		if notice == l.what {
			parts = append(parts, "notice period")
		}
		if salary == l.what {
			parts = append(parts, "salary")
		}
		if len(parts) > 0 {
			lines = append(lines, l.start+strings.Join(parts, ", ")+".")
		}
	}
	if len(lines) == 0 && recorded {
		return "Update call: the whole call is kept as a sensitive note."
	}
	return strings.Join(lines, "\n")
}
