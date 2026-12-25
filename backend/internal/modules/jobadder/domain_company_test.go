package jobadder

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestWhatElseIsReadOfAJobAdderCompany(t *testing.T) {
	c := ReadCompany([]byte(`{"companyId":1,"name":"Northwind","social":{"linkedin":"http://my.linkedin.com/company/northwind-trading/about?trk=1"},
		"primaryAddress":{"street":["12 Jalan Satu","Taman Dua"],"city":"Shah Alam","state":"Selangor","postalCode":"40000","country":"Malaysia","countryCode":"MY"},
		"industry":{"name":"Logistics"}}`))
	assert.Equal(t, []string{"https://www.linkedin.com/company/northwind-trading", "12 Jalan Satu, Taman Dua, 40000, Selangor", "Shah Alam", "MY", "Logistics"},
		[]string{ptr(c.LinkedinURL), ptr(c.Address), ptr(c.City), ptr(c.Country), ptr(c.Industry)})
	c = ReadCompany([]byte(`{"custom":[{"name":"Linked In","value":"https:\/\/www.linkedin.com\/company\/bluewater\/"}],"primaryAddress":{"city":"Ipoh","country":"Nowhere"}}`))
	assert.Equal(t, []string{"https://www.linkedin.com/company/bluewater", "", "Ipoh", ""}, []string{ptr(c.LinkedinURL), ptr(c.Address), ptr(c.City), ptr(c.Country)},
		"a custom field for it; a country HyPlug does not know is none")
	c = ReadCompany([]byte(`{"website":"https://linkedin.com/company/bluewater"}`))
	assert.Equal(t, "https://www.linkedin.com/company/bluewater", ptr(c.LinkedinURL), "written as its website")
	assert.Nil(t, c.Website)
	c = ReadCompany([]byte(`{"summary":"Part of https://www.linkedin.com/company/bluewater-group","custom":[{"name":"Notes","value":"linkedin.com/company/bluewater-group"}]}`))
	assert.Nil(t, c.LinkedinURL, "one its words name may be another company's")
	c = ReadCompany([]byte(`{"social":{"linkedin":"https://www.linkedin.com/in/dana-lim"}}`))
	assert.Nil(t, c.LinkedinURL, "a person's is not a company's page")
	c = ReadCompany([]byte(`{"social":{"linkedin":"https://www.linkedin.com/company/northwind"},"hyplug":{"linkedinUrl":null,"size":"small"}}`))
	assert.Nil(t, c.LinkedinURL, "emptied on the Waiting list")
	assert.Equal(t, "small", ptr(c.Size))
}

// JobAdder's website field may be all it has of the company's LinkedIn page:
// the page stays the company's when its website is put right.
func TestAnEditedWebsiteLeavesALinkedinPageWrittenAsTheWebsite(t *testing.T) {
	page := "https://www.linkedin.com/company/bluewater"
	for _, record := range []string{`{"website":"https://linkedin.com/company/bluewater"}`, `{"primaryAddress":{"website":"linkedin.com/company/bluewater"}}`} {
		c := ReadCompany(applied(t, "companies", record, Edits{"website": val("https://bluewater.example")}))
		assert.Equal(t, []string{"https://bluewater.example", page}, []string{ptr(c.Website), ptr(c.LinkedinURL)}, record)
		assert.Equal(t, page, ptr(ReadCompany(applied(t, "companies", record, Edits{"website": {}})).LinkedinURL), "%s: emptied", record)
		c = ReadCompany(applied(t, "companies", record, Edits{"website": val("https://bluewater.example"), "linkedinUrl": {}}))
		assert.Nil(t, c.LinkedinURL, "%s: the page emptied too", record)
	}
	c := ReadCompany(applied(t, "companies", `{"website":"https://a.example"}`, Edits{"website": val("https://b.example")}))
	assert.Nil(t, c.LinkedinURL)
}
