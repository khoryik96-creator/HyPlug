package jobadder

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

var agencysCategories = []Category{{"prospective_client", "Prospective Client"}, {"signed_client", "Signed Client"}, {"vip_client", "VIP Client"},
	{"gold", "Gold Partner"}}

func TestACompanysCategoryIsReadFromItsStatusInJobAdder(t *testing.T) {
	for record, want := range map[string]string{
		`{"status":{"name":"Signed client"}}`:       "signed_client",
		`{"status":{"statusId":1,"name":"Client"}}`: "signed_client",
		`{"status":"Active"}`:                       "",
		`{}`:                                        "",
		`{"status":{"name":"VIP"}}`:                 "vip_client",
		`{"status":{"name":"Prospect"}}`:            "prospective_client",
		`{"status":{"name":"Potential client"}}`:    "prospective_client",
		`{"status":{"name":"Lead - to be signed"}}`: "prospective_client",
		`{"status":{"name":"gold partner"}}`:        "gold",
		`{"status":{"name":"Former client"}}`:       "",
		`{"status":{"name":"Not signed"}}`:          "",
		`{"status":{"name":"Inactive"}}`:            "",
		`{"status":{"name":"Client"},"custom":[{"fieldId":3,"name":"Account tier","value":"VIP"}]}`:                "vip_client",
		`{"status":{"name":"Active"},"custom":[{"fieldId":3,"name":"Client type","value":["Key account"]}]}`:       "vip_client",
		`{"status":{"name":"Prospect"},"custom":[{"fieldId":4,"name":"Signed terms?","value":true}]}`:              "signed_client",
		`{"status":{"name":"Active"},"custom":[{"fieldId":4,"name":"VIP client","value":"Yes"}]}`:                  "vip_client",
		`{"status":{"name":"Active"},"custom":[{"fieldId":4,"name":"VIP client","value":"No"}]}`:                   "",
		`{"status":{"name":"Active"},"custom":[{"fieldId":4,"name":"VIP client","value":false}]}`:                  "",
		`{"status":{"name":"Active"},"custom":[{"fieldId":4,"name":"Is VIP?","value":"Yes"}]}`:                     "vip_client",
		`{"status":{"name":"Active"},"custom":[{"fieldId":6,"name":"Business type","value":"Customer support"}]}`:  "",
		`{"status":{"name":"Active"},"custom":[{"fieldId":5,"name":"Notes","value":"A signed client of theirs"}]}`: "",
		`{"status":{"name":"VIP"},"hyplug":{"category":"signed_client"}}`:                                          "signed_client", // chosen on the Waiting list
		`{"status":{"name":"VIP"},"hyplug":{"category":null}}`:                                                     "",              // and emptied there
	} {
		assert.Equal(t, want, ReadCompany([]byte(record)).CategoryIn(agencysCategories, nil), record)
	}
	assert.Empty(t, ReadCompany([]byte(`{"status":{"name":"VIP"}}`)).CategoryIn(agencysCategories[:2], nil), "one the agency no longer uses is not given")
}

func TestSignedTermsSayACompanyIsASignedClientWhenNothingSaysOtherwise(t *testing.T) {
	signed := []CompanyFile{{"Company profile.pdf", "Other"}, {"Signed_TOB_2021.pdf", "Terms"}}
	of := func(record string, files ...CompanyFile) string {
		key, _ := ReadCompany([]byte(record)).categoryFrom(agencysCategories, files)
		return key
	}
	assert.Equal(t, "signed_client", of(`{"status":{"name":"Active"}}`, signed...))
	assert.Equal(t, "signed_client", of(`{}`, CompanyFile{"Northwind terms of business.docx", "Other"}), "by its name")
	assert.Equal(t, "vip_client", of(`{"status":{"name":"VIP"}}`, signed...))
	assert.Empty(t, of(`{"status":{"name":"Former client"}}`, signed...), "signed once")
	assert.Empty(t, of(`{}`, CompanyFile{"Terms of Business - DRAFT.docx", "Terms"}))
	assert.Empty(t, of(`{}`, CompanyFile{"Terms template.docx", "Other"}, CompanyFile{"Logo.png", "Other"}))
	_, from := ReadCompany([]byte(`{}`)).categoryFrom(agencysCategories, signed)
	assert.Equal(t, "Signed_TOB_2021.pdf", from)
}

func TestACompanysFileGoesWithItsTermsBenefitsOrOtherDocuments(t *testing.T) {
	for file, want := range map[CompanyFile]string{
		{"scan0001.pdf", "Terms"}:                 "terms",
		{"Service_Agreement_signed.pdf", "Other"}: "terms",
		{"Northwind T&C 2020.pdf", ""}:            "terms",
		{"Employee-Handbook.pdf", "Other"}:        "benefits",
		{"Medical insurance.pdf", "Other"}:        "benefits",
		{"Org chart.png", "Other"}:                "other",
		{"October report.xlsx", "Other"}:          "other",
	} {
		assert.Equal(t, want, file.Section(), file.Name)
	}
}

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
