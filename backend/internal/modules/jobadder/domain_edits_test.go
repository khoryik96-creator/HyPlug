package jobadder

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func applied(t *testing.T, entity, record string, e Edits) []byte {
	t.Helper()
	out, err := ApplyEdits(entity, []byte(record), e)
	require.NoError(t, err)
	return out
}

func val(v string) Edit { return Edit{Value: &v} }

// Every field that can be edited reads back as edited, emptied where it may
// be, whatever other places JobAdder wrote it in; and one put back as
// JobAdder sent it reads as before.
func TestEveryEditedFieldIsReadAsEdited(t *testing.T) {
	records := map[string]string{
		"companies": `{"companyId":1001,"name":"Northwind","website":"https://a.example","url":"https://b.example","webSite":"https://c.example",
			"phone":"1","primaryAddress":{"url":"https://d.example","website":"https://e.example","phone":"2","street":["1 Jalan Satu"],"city":"Ipoh",
			"countryCode":"MY"},"social":{"linkedin":"https://www.linkedin.com/company/northwind"},"industry":"Logistics",
			"hyplug":{"category":"signed_client","size":"small","about":"Moves things."}}`,
		"contacts": `{"contactId":1101,"firstName":"Dana","lastName":"Lim","position":"Buyer","title":"Ms","email":"dana.lim@northwind.example",
			"mobile":"1","phone":"2","company":{"companyId":1001,"name":"Northwind"}}`,
		"jobs": `{"jobId":1201,"jobTitle":"Warehouse Manager","title":"Old","company":{"companyId":1001,"name":"Northwind"},
			"contact":{"contactId":1101,"firstName":"Dana"},"location":{"name":"Ipoh"},"status":{"name":"Offer stage","active":true},
			"description":"a","jobDescription":"b"}`,
		"placements": `{"placementId":1301,"job":{"jobId":1201,"jobTitle":"A","title":"B","company":{"companyId":1001,"name":"Northwind"}},
			"company":{"name":"Other"},"startDate":"2016-02-01","endDate":"2017-02-01","status":"Cancelled","type":"Contract",
			"workType":"Temp","guarantee":{"days":30},"guaranteeEndDate":"2016-03-01"}`,
	}
	edits := map[string]Edits{
		"companies": {"name": val("Bluewater Logistics"), "website": val("https://www.bluewater.example"), "phone": val("3"),
			"category": val("vip_client"), "linkedinUrl": val("https://www.linkedin.com/company/bluewater"), "industry": val("Shipping"), "size": val("large"),
			"address": val("2 Jalan Dua"), "city": val("Klang"), "country": val("SG"), "about": val("Ships things.")},
		"contacts": {"firstName": val("Mei"), "lastName": val("Tan"), "position": val("Head of Talent"), "email": val("mei@bluewater.example"),
			"mobile": val("3"), "phone": val("4"), "company": {Value: s("Bluewater Logistics"), ID: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7"}},
		"jobs": {"title": val("Site Manager"), "company": {Value: s("Bluewater Logistics"), ID: "1002"}, "contact": {Value: s("Mei Tan"), ID: "1102"},
			"location": val("Klang"), "status": val("filled"), "description": val("c")},
		"placements": {"startDate": val("2016-04-01"), "endDate": val("2016-09-30"), "jobTitle": val("Site Manager"), "companyName": val("Bluewater Logistics"),
			"status": val("active"), "type": val("permanent"), "guaranteeDays": val("60")},
	}
	for entity, record := range records {
		sent := EditValues(entity, []byte(record))
		require.Len(t, sent, len(EditFields(entity)), entity)
		require.Len(t, edits[entity], len(EditFields(entity)), entity)
		for _, f := range EditFields(entity) {
			require.NotNil(t, sent[f.Name].Value, "%s %s: the record gives it", entity, f.Name)
			want := edits[entity][f.Name]
			got := EditValues(entity, applied(t, entity, record, Edits{f.Name: want}))
			assert.Equal(t, want, got[f.Name], "%s %s", entity, f.Name)
			for _, other := range EditFields(entity) {
				if other.Name != f.Name {
					assert.Equal(t, sent[other.Name], got[other.Name], "%s: %s edited leaves %s", entity, f.Name, other.Name)
				}
			}
			if !f.Required {
				got := EditValues(entity, applied(t, entity, record, Edits{f.Name: {}}))
				if f.Name == "guaranteeDays" {
					assert.Equal(t, "0", *got[f.Name].Value)
					continue
				}
				assert.Equal(t, Edit{}, got[f.Name], "%s %s emptied", entity, f.Name)
			}
		}
		assert.Equal(t, edits[entity], EditValues(entity, applied(t, entity, record, edits[entity])), "%s: all at once", entity)
		assert.Equal(t, edits[entity], EditValues(entity, applied(t, entity, `{}`, edits[entity])), "%s: on a record that gives none", entity)
		assert.JSONEq(t, record, string(applied(t, entity, record, nil)), "%s: no edits, the record itself", entity)
	}
}

func TestAnEditedStatusLeavesJobAddersOwnBesideIt(t *testing.T) {
	j := ReadJob(applied(t, "jobs", `{"status":{"name":"Offer stage","active":true}}`, Edits{"status": val("closed")}))
	assert.Equal(t, "closed", j.Status)
	assert.Equal(t, "Offer stage", *j.SourceStatus)
	p := ReadPlacement(applied(t, "placements", `{"status":"Cancelled"}`, Edits{"status": val("active")}))
	assert.False(t, p.Cancelled)
	assert.Equal(t, "Cancelled", *p.SourceStatus)
}

func TestAnEditKeepsTheRestOfTheRecordAsWritten(t *testing.T) {
	out := applied(t, "jobs", `{"jobId":12345678901234567890,"custom":[{"a":1.10}],"title":"A"}`, Edits{"title": val("B")})
	var o map[string]json.RawMessage
	require.NoError(t, json.Unmarshal(out, &o))
	assert.Equal(t, "12345678901234567890", string(o["jobId"]))
	assert.Equal(t, `[{"a":1.10}]`, string(o["custom"]))
}

func TestOnlyWhatAScoreReadsMakesAContactScoredAgain(t *testing.T) {
	sha := sha256Hex([]byte("record"))
	as := func(entity string, e Edits) *string { return e.ScoredAs(entity, sha) }
	assert.Nil(t, as("contacts", nil))
	assert.Nil(t, as("contacts", Edits{"phone": val("1"), "position": val("Buyer")}))
	assert.Nil(t, as("companies", Edits{"name": val("Bluewater Logistics")}))
	email := as("contacts", Edits{"email": val("mei@bluewater.example")})
	require.NotNil(t, email)
	assert.NotEqual(t, sha, *email)
	assert.Equal(t, *email, *as("contacts", Edits{"email": val("mei@bluewater.example"), "phone": val("1")}))
	assert.NotEqual(t, *email, *as("contacts", Edits{"email": val("arif@bluewater.example")}))
}

func TestEditsAreReadBackAsKept(t *testing.T) {
	e := Edits{"email": {}, "company": {Value: s("Northwind"), ID: "1001"}}
	back, err := ReadEdits(e.Kept())
	require.NoError(t, err)
	assert.Equal(t, e, back)
	assert.Nil(t, Edits{}.Kept())
	none, err := ReadEdits(nil)
	require.NoError(t, err)
	assert.Empty(t, none)
	assert.True(t, Ref{ID: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7"}.InHyPlug())
	assert.False(t, Ref{ID: "1001"}.InHyPlug())
}
