package assistant

import (
	"context"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// fullDoor answers whatever is read with something in every field: whom a
// record is about as Siti Aisyah, and in all that people write freely, what
// says is, such as Arif Rahman and how to reach him.
type fullDoor struct{ says string }

const (
	arifR   = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7"
	graceG  = "cand_01jbz6w0m0k8q9x2r3s4t5v6w6"
	freely  = "Ask Arif Rahman on +60 12-345 6789 or arif.rahman@contoh.test"
	contoh  = "comp_01jbz6w0m0k8q9x2r3s4t5v6w8"
	manager = "jo_01jbz6w0m0k8q9x2r3s4t5v6w9"
)

func (d fullDoor) Get(_ context.Context, _ authz.Principal, _ string, _ url.Values, into any) error {
	d.fill(reflect.ValueOf(into).Elem(), "", "")
	return nil
}

func (d fullDoor) Search(ctx context.Context, p authz.Principal, path string, _, into any) error {
	return d.Get(ctx, p, path, nil, into)
}

func (fullDoor) Counts(context.Context, authz.Principal, string, any) ([]int, error) {
	return []int{3, 2, 1}, nil
}

// known is what stands in a field that nobody writes freely; every other
// text holds what the door says, so a new one that a look-up writes out
// without looking for names in it (looker.meet) makes this test fail.
func known(of, field string) (string, bool) {
	kind := map[string]string{"Candidate": siti, "Contact": meiTan, "JobBriefContact": meiTan, "Company": contoh, "JobOrder": manager}
	named := map[string]string{"Candidate": "Siti Aisyah", "Contact": "Mei Tan", "JobBriefContact": "Mei Tan", "Company": "Contoh Berhad", "CompanyNamedLike": "Contoh Berhad", "User": "Farah Aziz", "Interviewer": "Farah Aziz", "Feedback": "Farah Aziz", "TeamGroup": "North"}
	of = strings.TrimSuffix(of, "Summary")
	switch {
	case field == "Id" && kind[of] != "":
		return kind[of], true
	case field == "Name" && named[of] != "":
		return named[of], true
	case field == "Title" && of != "Interview" && of != "CalendarEvent" && of != "Task":
		return "Finance Manager", true // a job's, or someone's at work
	case field == "ReasonNote": // someone the rest of a candidate's profile does not name
		return "Grace Goh said no", true
	case field == "Location" && of == "CalendarEvent", field == "Label" && of != "FunnelStage":
		return "", false
	case of == "AttachmentCount": // of the placement read, which has no id here either
		return "", true
	case strings.HasSuffix(field, "Id"):
		return map[string]string{"CandidateId": siti, "ContactId": meiTan, "CompanyId": contoh, "JobId": manager, "SubjectId": contoh}[field], true
	}
	v, ok := map[string]string{
		"FullName": "Siti Aisyah", "CandidateName": "Siti Aisyah", "ContactName": "Mei Tan", "CompanyName": "Contoh Berhad", "SubjectName": "Contoh Berhad", "Company": "Contoh Berhad", "CurrentCompany": "Contoh Berhad",
		"OwnerName": "Farah Aziz", "AuthorName": "Farah Aziz", "RecruiterName": "Farah Aziz", "SentByName": "Farah Aziz", "UserName": "Farah Aziz", "ActorName": "Farah Aziz",
		"JobTitle": "Finance Manager", "CurrentTitle": "Finance Manager", "CandidateTitle": "Finance Manager", "Qualification": "Diploma", "Institution": "Kolej Contoh", "Specialization": "Finance",
		"Industry": "Logistics", "City": "Ipoh", "Country": "MY", "Location": "Ipoh", "Nationality": "MY", "StartDate": "2024-01", "EndDate": "2025-01", "Month": "2026-12", "ClaimType": "Travel", "Action": "note.added",
		"Currency": "MYR", "SalaryCurrency": "MYR", "FeeCurrency": "MYR", "Website": "https://contoh.test", "RegistrationNumber": "1234", "Source": "referral",
		"Category": "vip_client", "Role": "hiring_manager", "Step": "kiv", "Label": "Interview", // keys and names from Settings
		"Amount": "8500", "Min": "8500", "Max": "9500", "Total": "8500", "Paid": "8500", "Invoiced": "8500", "NotInvoiced": "8500", "Fee": "8500", "FeeAmount": "8500", "FeePercent": "20", "Expected": "8500", "Full": "8500",
		"SalaryFrom": "8500", "SalaryBelow": "9500", "NextCursor": "",
	}[field]
	return v, ok
}

func (d fullDoor) fill(v reflect.Value, of, field string) {
	switch t := v.Type(); {
	case t == reflect.TypeFor[time.Time]():
		v.Set(reflect.ValueOf(time.Date(2026, 12, 30, 4, 0, 0, 0, time.UTC)))
	case t == reflect.TypeFor[openapi_types.Date]():
		v.Set(reflect.ValueOf(openapi_types.Date{Time: time.Date(2026, 12, 30, 0, 0, 0, 0, time.UTC)}))
	case t.Kind() == reflect.String && t.Name() != "string": // one of a few words of HyPlug's own, or an email
		if s, ok := known(of, field); ok {
			v.SetString(s)
		} else if field == "Email" {
			v.SetString("siti@contoh.test")
		} else {
			v.SetString("active")
		}
	case t.Kind() == reflect.String:
		s, ok := known(of, field)
		if !ok {
			s = d.says
		}
		if of == "Company" && field == "Phone" {
			s = "03-1234 5678" // a company's own is no one's
		}
		v.SetString(s)
	case t.Kind() == reflect.Bool:
		v.SetBool(true)
	case v.CanInt():
		v.SetInt(3)
	case v.CanFloat():
		v.SetFloat(3)
	case t.Kind() == reflect.Pointer:
		v.Set(reflect.New(t.Elem()))
		d.fill(v.Elem(), of, field)
	case t.Kind() == reflect.Slice:
		v.Set(reflect.MakeSlice(t, 1, 1))
		d.fill(v.Index(0), of, field)
	case t.Kind() == reflect.Map && t.Key().Kind() == reflect.Bool: // nullable
		of1 := reflect.New(t.Elem()).Elem()
		d.fill(of1, of, field)
		v.Set(reflect.MakeMap(t))
		v.SetMapIndex(reflect.ValueOf(true), of1)
	case t.Kind() == reflect.Struct:
		for i := range t.NumField() {
			d.fill(v.Field(i), t.Name(), t.Field(i).Name)
		}
	}
}

// Whatever a look-up reads, the AI is given nobody's name but colleagues' and
// clients', and nobody's phone number or email.
func TestNoLookUpNamesAnyone(t *testing.T) {
	asks := map[string][]string{
		"contacts": {"company: Contoh Berhad", "search: finance", "company: Contoh Berhad | search: Mei", "folder: x"}, "history": {"who: Contact 2"},
		"notes":     {"who: Candidate 1", "who: Contact 2", "company: Contoh Berhad", "job: Finance Manager", "who: Candidate 1 | search: Arif Rahman"},
		"candidate": {"who: Candidate 1"}, "contact": {"who: Contact 2"}, "emails": {"who: Candidate 1", "who: Contact 2", "who: Contact 2 | search: arif rahman"}, "job": {"job: Finance Manager"},
		"candidates": {"search: finance", "cv: finance", "folder: x"}, "clients": {"search: contoh", "industry: logistics", "folder: x"},
		"client": {"company: Contoh Berhad"}, "terms": {"company: Contoh Berhad"}, "benefits": {"company: Contoh Berhad"},
	}
	met := 0
	for i := range lookUps {
		for _, with := range append(slices.Clone(asks[lookUps[i].name]), "")[:max(1, len(asks[lookUps[i].name]))] {
			line := strings.TrimSuffix(lookUps[i].name+" | "+with, " | ")
			t.Run(line, func(t *testing.T) {
				l := &looker{door: fullDoor{freely}, p: authz.NewPrincipal("t", "user_1", "", "Farah Aziz", api.RoleOwner), now: time.Date(2026, 12, 30, 4, 0, 0, 0, time.UTC), zone: time.UTC,
					labels: Labels{siti, meiTan}, names: map[string]string{siti: "Siti Aisyah", meiTan: "Mei Tan"}, called: map[string]string{}, needs: map[api.Permission]bool{},
					find: func(_ context.Context, text string) (inText, error) {
						found := inText{people: map[string]string{}}
						for id, name := range map[string]string{arifR: "Arif Rahman", graceG: "Grace Goh"} {
							if strings.Contains(text, name) {
								found.people[id] = name
							}
						}
						return found, nil
					}}
				got := l.readAll(t.Context(), []string{line})
				require.Len(t, got, 1)
				said := got[0].Title + "\n" + got[0].Text
				t.Log(said)
				for _, never := range []string{"Arif", "Rahman", "Grace", "Goh", "Siti", "Aisyah", "Mei Tan", "345 6789", "arif.", "siti@", "could not be read", "no such look-up"} {
					assert.NotContains(t, said, never)
				}
				if strings.Contains(said, "Ask Candidate 3 on [phone removed] or [email removed]") {
					met++
				}
			})
		}
	}
	assert.GreaterOrEqual(t, met, 16, "what people wrote is there, with their labels in it")
}

// Whom a row is about is known before what was written of them there goes to
// the AI: an interviewer's feedback calls them by their first name alone,
// which is looked for of nobody else.
func TestWhomALookUpIsAboutIsNeverCalledByTheirFirstName(t *testing.T) {
	for _, line := range []string{"interviews", "offers", "tasks", "candidates | search: finance", "candidate | who: Siti Aisyah", "contact | who: Siti Aisyah", "job | job: Finance Manager"} {
		t.Run(line, func(t *testing.T) {
			l := lookerFor(api.RoleOwner, fullDoor{"Siti answered well"})
			l.labels, l.names = nil, map[string]string{} // a new chat: nobody has a label yet
			got := l.readAll(t.Context(), []string{line})
			require.Len(t, got, 1)
			assert.Regexp(t, `(Candidate|Contact) \d answered well`, got[0].Text)
			assert.NotContains(t, got[0].Text, "Siti")
		})
	}
}
