package app_test

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
)

// What is known of a candidate, for who is worth a call again (matching):
// where they work and since when, and when anybody last dealt with them.
func TestWhatIsKnownOfACandidatesPast(t *testing.T) {
	day := func(s string) *time.Time {
		at, err := time.Parse(time.DateOnly, s)
		if err != nil {
			t.Fatal(err)
		}
		return &at
	}
	added := *day("2023-02-01")
	at := func(n candidates.Now) matching.Past {
		n.AddedAt = added
		return app.PastOf(n, []string{"Bluewater Logistics"}, nil, nil, nil, nil, nil)
	}

	got := at(candidates.Now{Employer: "Northwind Trading Sdn Bhd", RoleCompany: "Northwind Trading", RoleSince: "2021", Availability: "passive"})
	assert.Equal(t, matching.Past{Company: "Northwind Trading Sdn Bhd", Since: "2021", Availability: "passive", Touched: &added}, got, "the day they were added, somebody dealt with them")
	got = at(candidates.Now{Employer: "Contoh Berhad", RoleCompany: "Northwind Trading", RoleSince: "2021"})
	assert.Empty(t, got.Since, "they moved since their history was read: since when is not known")
	got = at(candidates.Now{RoleCompany: "Northwind Trading", RoleSince: "2021"})
	assert.Equal(t, "Northwind Trading", got.Company, "their history's, with none on the profile")
	assert.Equal(t, "2021", got.Since)
	assert.Equal(t, "2021", at(candidates.Now{Employer: "Northwind Trading", RoleSince: "2021"}).Since, "a role with no company named")
	assert.False(t, got.OffLimits)
	assert.True(t, at(candidates.Now{Employer: "Bluewater Logistics Sdn. Bhd."}).OffLimits, "the client's own")
	assert.True(t, at(candidates.Now{Employer: "Contoh Berhad", RoleCompany: "Bluewater Logistics"}).OffLimits, "or perhaps still")

	n := candidates.Now{Employer: "Northwind Trading", RoleCompany: "Northwind Trading", RoleSince: "2021", AddedAt: added}
	cvs := []documents.CVAdded{{At: *day("2024-03-01")}, {At: *day("2022-01-01")}}
	got = app.PastOf(n, nil, nil, cvs, day("2023-05-01"), day("2023-06-01"), nil)
	assert.Equal(t, day("2023-06-01"), got.LastContact, "the later of a note and an email")
	assert.Equal(t, day("2024-03-01"), got.CVFrom)
	assert.Equal(t, day("2024-03-01"), got.Touched, "they sent a CV since")
	got = app.PastOf(n, nil, nil, nil, nil, nil, day("2025-01-01"))
	assert.Nil(t, got.LastContact, "put on a job is no contact")
	assert.Equal(t, day("2025-01-01"), got.Touched)

	// Made by the JobAdder import: that day is not one anybody dealt with them, nor is that of a CV it brought undated.
	came := *day("2026-12-24")
	made := n
	made.AddedAt = came.Add(-time.Second)
	in := []jobadder.BroughtAs{{PersonID: "jap_2", At: came.AddDate(0, 0, 2)}, {PersonID: "jap_1", At: came}}
	got = app.PastOf(made, nil, in, []documents.CVAdded{{At: came, Imported: true}}, nil, nil, nil)
	assert.Nil(t, got.Touched)
	assert.Nil(t, got.CVFrom)
	got = app.PastOf(made, nil, in, []documents.CVAdded{{At: came, Imported: true}, {At: *day("2019-04-01"), Imported: true}}, nil, nil, nil)
	assert.Equal(t, day("2019-04-01"), got.CVFrom, "by its date there")
	uploaded := came.Add(time.Hour)
	got = app.PastOf(made, nil, in, []documents.CVAdded{{At: uploaded}}, nil, nil, nil)
	assert.Equal(t, &uploaded, got.Touched, "a CV someone added since")
	assert.Equal(t, &added, app.PastOf(n, nil, in, nil, nil, nil, nil).Touched, "in HyPlug before the import, which joined them")
}
