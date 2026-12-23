package jobadder

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestWhatSettingAFieldOfAWaitingRecordMakesOfIt(t *testing.T) {
	name, location, description := EditField{"title", true}, EditField{"location", false}, EditField{"description", false}
	s := func(v string) *string { return &v }
	for _, c := range []struct {
		what                      string
		f                         EditField
		typed, checked, now, sent *string
		wrong                     string
		edit                      Edit
		none                      bool
		why                       string
	}{
		{"set", location, s(" Klang "), s("Klang"), s("Ipoh"), s("Ipoh"), "", Edit{Value: s("Klang")}, false, ""},
		{"emptied", location, nil, nil, s("Ipoh"), s("Ipoh"), "", Edit{}, false, ""},
		{"as it is", location, s("Klang"), s("Klang"), s("Klang"), s("Ipoh"), "", Edit{Value: s("Klang")}, false, ""},
		{"as JobAdder sent it", location, s("Ipoh"), s("Ipoh"), s("Klang"), s("Ipoh"), "", Edit{}, true, ""},
		{"tidied, as JobAdder sent it", location, s("shah  alam"), s("Shah Alam"), s("Klang"), s("Shah Alam"), "", Edit{}, true, ""},
		{"never given, still none", location, s(""), nil, nil, nil, "", Edit{}, true, ""},
		{"required", name, s(" "), nil, s("Driver"), s("Driver"), "is required", Edit{}, false, "is required"},
		{"required, emptied as JobAdder had it", name, s(""), nil, s("Driver"), nil, "is required", Edit{}, false, "is required"},
		{"wrong by the form", location, s("?"), s("?"), nil, nil, "is no place", Edit{}, false, "is no place"},
		{"money", name, s("Driver RM 4,500"), s("Driver RM 4,500"), s("Driver"), s("Driver"), "", Edit{}, false,
			"has an amount of money in it: pay and fees are not edited here"},
		{"shown without its money", name, s("Driver [amount removed]"), s("Driver [amount removed]"), s("Driver RM 4,500"), s("Driver RM 4,500"), "",
			Edit{Value: s("Driver RM 4,500")}, true, ""},
		{"its place left in", name, s("Lorry Driver [amount removed]"), s("Lorry Driver [amount removed]"), s("Driver RM 4,500"), s("Driver RM 4,500"), "",
			Edit{}, false, "still says [amount removed]: take that out"},
		{"money in a long text", description, s("Drives."), s("Drives."), s("Pays RM 4,500."), s("Pays RM 4,500."), "", Edit{}, false,
			"cannot be edited here: an amount of money was taken out of this text, and saving would lose it"},
	} {
		edit, none, why := textEdit("jobs", c.f, c.typed, c.checked, c.wrong, c.now, c.sent)
		assert.Equal(t, c.why, why, c.what)
		assert.Equal(t, c.none, none, c.what)
		if !none && why == "" {
			assert.Equal(t, c.edit, edit, c.what)
		}
	}
	_, _, why := textEdit("contacts", EditField{"phone", false}, s("1,000"), s("1,000"), "", nil, nil)
	assert.Empty(t, why, "a number to call is no money")
}

func TestAWaitingPlacementsDates(t *testing.T) {
	s := func(v string) *string { return &v }
	for _, c := range []struct {
		start, end *string
		endChanged bool
		field, why string
	}{
		{s("2016-05-02"), s("2016-05-02"), true, "", ""},
		{s("2016-05-02"), nil, true, "", ""},
		{s("2016-05-02"), s("2016-05-01"), true, "endDate", "is before the start date"},
		{s("2016-05-02"), s("2016-02-01"), false, "startDate", "is after the end date, 1 Feb 2016: change that too"},
	} {
		field, why := datesRunBackwards(c.start, c.end, c.endChanged)
		assert.Equal(t, [2]string{c.field, c.why}, [2]string{field, why})
	}
	v, errs := checkPlacement(map[string]*string{"guaranteeDays": nil, "jobTitle": s("  Store   Manager ")})
	assert.Empty(t, errs)
	assert.Equal(t, [2]string{"0", "Store Manager"}, [2]string{*v["guaranteeDays"], *v["jobTitle"]})
}
