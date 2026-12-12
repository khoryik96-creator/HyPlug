package leads

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
)

func days(n int) *int { return &n }

func reasonWords(rs []InboxReason) []string {
	out := []string{}
	for _, r := range rs {
		out = append(out, r.Words)
	}
	return out
}

func TestInboxReasons(t *testing.T) {
	t.Parallel()
	for name, tc := range map[string]struct {
		sig    Signals
		people int
		want   []string
	}{
		"nothing known":          {Signals{Roles: 1}, 0, []string{}},
		"posted today":           {Signals{Roles: 1, OpenDays: days(0)}, 0, []string{"Posted today"}},
		"yesterday":              {Signals{Roles: 1, OpenDays: days(1)}, 0, []string{"Posted yesterday"}},
		"five days":              {Signals{Roles: 1, OpenDays: days(5)}, 0, []string{"Posted 5 days ago"}},
		"two weeks: nothing":     {Signals{Roles: 1, OpenDays: days(14)}, 0, []string{}},
		"open long":              {Signals{Roles: 1, OpenDays: days(45)}, 0, []string{"Open 45 days: hard to fill"}},
		"reposted, not twice":    {Signals{Roles: 1, OpenDays: days(45), Reposted: true}, 0, []string{"Posted again: hard to fill"}},
		"client first":           {Signals{Roles: 2, OpenDays: days(2), Client: true}, 1, []string{"A client", "Posted 2 days ago", "1 of your candidates fits", "Hiring 2 roles"}},
		"many people, many jobs": {Signals{Roles: 6, OpenDays: days(3)}, 4, []string{"4 of your candidates fit", "Hiring 6 roles", "Posted 3 days ago"}},
	} {
		assert.Equal(t, tc.want, reasonWords(InboxReasons(tc.sig, tc.people)), name)
	}
}

func TestRankInbox(t *testing.T) {
	t.Parallel()
	at := time.Date(2026, 12, 12, 8, 0, 0, 0, time.UTC)
	lead := func(id string, seen time.Time, sig Signals) LeadView {
		return LeadView{Lead: store.JobLead{ID: id, FirstSeenAt: seen}, Signals: &sig}
	}
	views := []LeadView{
		lead("old", at.Add(-48*time.Hour), Signals{Roles: 1, OpenDays: days(2)}),
		lead("new", at, Signals{Roles: 1, OpenDays: days(2)}),
		lead("client", at.Add(-72*time.Hour), Signals{Roles: 1, OpenDays: days(3), Client: true}),
		lead("people", at.Add(-96*time.Hour), Signals{Roles: 1}),
		{Lead: store.JobLead{ID: "unknown", FirstSeenAt: at}},
	}
	items, more := RankInbox(views, map[string]int{"people": 2}, 3)
	ids := []string{}
	for _, it := range items {
		ids = append(ids, it.View.Lead.ID)
	}
	assert.Equal(t, []string{"client", "people", "new"}, ids, "equal weights: the newest first")
	assert.Equal(t, 2, more)
	assert.Equal(t, 2, items[1].People)
	assert.Equal(t, []string{"2 of your candidates fit"}, items[1].Why)
}
