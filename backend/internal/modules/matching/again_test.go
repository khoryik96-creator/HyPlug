package matching

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

var againNow = time.Date(2026, 12, 27, 3, 0, 0, 0, time.UTC)

func TestWhoIsWorthACallAgain(t *testing.T) {
	ago := func(years, months, days int) *time.Time {
		at := againNow.AddDate(-years, -months, -days)
		return &at
	}
	for name, c := range map[string]struct {
		past Past
		want bool
	}{
		"two years in the same role, never dealt with":       {Past{Since: "2024-12"}, true},
		"called seven months ago":                            {Past{Since: "2021", LastContact: ago(0, 7, 0), Touched: ago(0, 7, 0)}, true},
		"called five months ago":                             {Past{Since: "2021", LastContact: ago(0, 5, 0), Touched: ago(0, 5, 0)}, false},
		"put on a job last week, with nobody in touch since": {Past{Since: "2021", LastContact: ago(3, 0, 0), Touched: ago(0, 0, 7)}, false},
		"in the role for less than two years":                {Past{Since: "2025-01"}, false},
		"not known since when":                               {Past{}, false},
		"looking out, whenever the role began":               {Past{Availability: "looking", Since: "2026-01", Touched: ago(0, 8, 0)}, true},
		"looking out, but called last month":                 {Past{Availability: "looking", Touched: ago(0, 1, 0)}, false},
		"open to offers":                                     {Past{Availability: "passive", Since: "2020-05"}, true},
		"not looking":                                        {Past{Availability: "not_looking", Since: "2015"}, false},
		"placed":                                             {Past{Availability: "placed", Since: "2015"}, false},
		"off limits for the job":                             {Past{Since: "2015", OffLimits: true}, false},
	} {
		assert.Equal(t, c.want, WorthACall(c.past, againNow) != nil, name)
	}

	last, cv := ago(1, 0, 0), ago(4, 0, 0)
	assert.Equal(t, &CallAgain{Company: "Northwind Trading", Since: "2021-03", Looking: true, LastContact: last, CVFrom: cv},
		WorthACall(Past{Availability: "looking", Company: "Northwind Trading", Since: "2021-03", LastContact: last, Touched: last, CVFrom: cv}, againNow), "with why")
}

func TestHowLongSomeoneIsInTheirRole(t *testing.T) {
	for since, want := range map[string]bool{
		"2024-12": true, "2025-01": false,
		"2024": true,  // from December 2024 at the latest: two years by now
		"2025": false, // may be two years soon, not surely now
		"2023": true, "": false, "Present": false, "03/2021": false,
	} {
		assert.Equal(t, want, longInRole(since, againNow), since)
	}
	november := time.Date(2026, 11, 30, 0, 0, 0, 0, time.UTC)
	assert.False(t, longInRole("2024", november), "it may have begun in December 2024")
}
