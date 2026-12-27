package jobadder

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

var agencysCategories = []Category{{"prospective_client", "Prospective Client"}, {"signed_client", "Signed Client"}, {"vip_client", "VIP Client"},
	{"gold", "Gold Partner"}, {"former", "Former Client"}}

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
		`{"status":{"name":"Former client"}}`:       "former", // the agency's own
		`{"status":{"name":"Former client"},"custom":[{"name":"Client type","value":"Client"}]}`: "former",
		`{"status":{"name":"Lost client"}}`: "",
		`{"status":{"name":"Not signed"}}`:  "",
		`{"status":{"name":"Inactive"}}`:    "",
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
		`{"status":{"name":"VIP"},"hyplug":{"category":"platinum"}}`:                                               "",              // taken out of Settings since
		// One that says it is no client now takes away what the others say of it, but not a VIP nor a category of the agency's own.
		`{"status":{"name":"Inactive"},"custom":[{"name":"Client type","value":"Client"}]}`:   "",
		`{"status":{"name":"Past client"},"custom":[{"name":"Signed terms?","value":"Yes"}]}`: "",
		`{"status":{"name":"Do not contact"},"tags":["Prospect"]}`:                            "",
		`{"status":{"name":"Inactive"},"custom":[{"name":"VIP","value":"Yes"}]}`:              "vip_client",
		`{"status":{"name":"Inactive"},"tags":["Gold partner"]}`:                              "gold",
		// Terms not signed: no signed client, but a prospect still.
		`{"status":{"name":"Client"},"custom":[{"name":"Signed terms?","value":"No"}]}`:      "",
		`{"status":{"name":"Prospect"},"custom":[{"name":"Signed terms?","value":false}]}`:   "prospective_client",
		`{"status":{"name":"Prospect - not signed"}}`:                                        "prospective_client",
		`{"status":{"name":"Client"},"tags":["Unsigned"]}`:                                   "",
		`{"status":{"name":"Client"},"custom":[{"name":"VIP client","value":"No"}]}`:         "signed_client",
		`{"status":{"name":"Client"},"tags":["Non-VIP"]}`:                                    "signed_client",
		`{"status":{"name":"Not a VIP client"}}`:                                             "",
		`{"status":{"name":"Client"},"custom":[{"name":"Key client status","value":false}]}`: "signed_client",
		// Each tag by itself: one of something else says nothing of the company as a client.
		`{"status":{"name":"Active"},"tags":["VIP","Past event guest"]}`:                                        "vip_client",
		`{"status":{"name":"Client"},"tags":[{"name":"Old office"},{"name":"No parking"}]}`:                     "signed_client",
		`{"status":{"name":"Active"},"tags":"Signed client, Golf day; Former supplier"}`:                        "signed_client",
		`{"status":{"name":"Client"},"tags":["Ex-client"]}`:                                                     "",
		`{"status":{"name":"Active"},"custom":[{"name":"Client type","value":["Key account","Past sponsor"]}]}`: "vip_client",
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
	assert.Empty(t, of(`{"status":{"name":"Past client"}}`, signed...), "signed once")
	assert.Empty(t, of(`{}`, CompanyFile{"Terms of Business - DRAFT.docx", "Terms"}))
	assert.Empty(t, of(`{}`, CompanyFile{"Terms template.docx", "Other"}, CompanyFile{"Logo.png", "Other"}))
	assert.Empty(t, of(`{"custom":[{"name":"Signed terms?","value":"No"}]}`, signed...), "asked, and answered no")
	assert.Empty(t, of(`{"custom":[{"name":"Signed terms?","value":false}]}`, signed...))
	assert.Equal(t, "signed_client", of(`{"custom":[{"name":"VIP client","value":"No"}]}`, signed...), "no VIP, but signed")
	assert.Equal(t, "signed_client", of(`{}`, CompanyFile{"Northwind Insurance - Terms of Business.pdf", "Other"}))
	for _, other := range []string{"NDA agreement.pdf", "Mutual Non-Disclosure Agreement signed.pdf", "Tenancy agreement 2019.pdf", "Employment Agreement - Dana.docx",
		"Data processing agreement.pdf", "Confidentiality agreement.pdf", "Office lease agreement.pdf", "Shareholders agreement.pdf"} {
		assert.Empty(t, of(`{}`, CompanyFile{other, "Other"}), other)
		assert.Empty(t, of(`{}`, CompanyFile{other, "Terms"}), "%s, though JobAdder keeps it as terms", other)
	}
	assert.Equal(t, "signed_client", of(`{}`, CompanyFile{"Terms of Business and NDA.pdf", "Other"}), "terms, with another agreement")
	_, from := ReadCompany([]byte(`{}`)).categoryFrom(agencysCategories, signed)
	assert.Equal(t, "Signed_TOB_2021.pdf", from)
}

func TestACompanysFileGoesWithItsTermsBenefitsOrOtherDocuments(t *testing.T) {
	for file, want := range map[CompanyFile]string{
		{"scan0001.pdf", "Terms"}:                    "terms",
		{"Service_Agreement_signed.pdf", "Other"}:    "terms",
		{"Northwind T&C 2020.pdf", ""}:               "terms",
		{"Employee-Handbook.pdf", "Other"}:           "benefits",
		{"Medical insurance.pdf", "Other"}:           "benefits",
		{"AIA Insurance Terms of Business.pdf", ""}:  "terms",
		{"Medical_Centre_Service_Agreement.pdf", ""}: "terms",
		{"Medical benefits terms.pdf", "Other"}:      "benefits",
		{"NDA agreement.pdf", "Other"}:               "other",
		{"Tenancy_agreement.pdf", "Other"}:           "other",
		{"Org chart.png", "Other"}:                   "other",
		{"October report.xlsx", "Other"}:             "other",
	} {
		assert.Equal(t, want, file.Section(), file.Name)
	}
}
