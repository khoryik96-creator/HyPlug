package meaning_test

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/meaning"
)

// The numbers handed on: the title matching best (its age counted), the
// title they hold now, the needs met on average, least and best, and
// whether their best title is in the job's field.
func TestTheNumbersACandidateWasComparedByAreHandedOn(t *testing.T) {
	t.Parallel()
	q := meaning.Query{HasRole: true, Needs: 3, Family: "finance", Near: []string{"accounting"}}
	e := meaning.Evidence{Read: true, SameRules: true, Profile: 0.3, PassageWhole: 0.4, Passage: "Month-end close", Needs: []float64{0.6, 0.2, 0.4}, Roles: []meaning.RoleSim{
		{Title: "Finance Manager", Family: ptr("finance"), EndYear: ptr(2024), Field: 0.9, Work: 0.7},
		{Title: "Sales Manager", Family: ptr("sales"), Now: true, Field: 0.3, Work: 0.35},
		{Title: "Clerk", Field: 0.1, Work: 0.1},
	}}
	s := meaning.SignalsOf(q, e, meaning.Score(q, e, 2026))
	assert.InDelta(t, 0.9*0.9, s.Role, 1e-9)
	s.Role = 0
	assert.Equal(t, meaning.Signals{Read: true, RoleNow: 0.35, Met: 0.4, NeedMin: 0.2, NeedMax: 0.6, Profile: 0.3, Passage: 0.4, Same: true}, roundMet(s))

	e.Roles = e.Roles[:1]
	assert.InDelta(t, 0.9, meaning.SignalsOf(q, e, meaning.Score(q, e, 2026)).RoleNow, 1e-9, "no job now: their latest")
	q.Family = "sales"
	assert.True(t, meaning.SignalsOf(q, e, meaning.Score(q, e, 2026)).Another)
}

func roundMet(s meaning.Signals) meaning.Signals {
	s.Met = math.Round(s.Met*1e6) / 1e6
	return s
}

// What there was nothing to compare is not known, never nought.
func TestWhatWasNotComparedIsNotKnown(t *testing.T) {
	t.Parallel()
	s := meaning.SignalsOf(meaning.Query{HasRole: true, Needs: 2}, meaning.Evidence{Words: 1}, meaning.Scored{})
	assert.False(t, s.Read)
	assert.True(t, math.IsNaN(s.Role) && math.IsNaN(s.Profile) && math.IsNaN(s.Met))
	s = meaning.SignalsOf(meaning.Query{HasRole: true, Needs: 2}, meaning.Evidence{Read: true, Profile: 0.2}, meaning.Scored{})
	assert.True(t, s.Read)
	assert.InDelta(t, 0.2, s.Profile, 1e-9)
	for _, v := range []float64{s.Role, s.RoleNow, s.Met, s.NeedMin, s.NeedMax, s.Passage} {
		assert.True(t, math.IsNaN(v), "no titles and no CV")
	}
}
