package app

// A job's brief (1.308.0): the calls with the client tagged Job brief (the
// notes module) and whom each was with (contacts), for the job's page (jobs)
// and for its possible candidates and scores (matching).

import (
	"cmp"
	"context"
	"maps"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

type jobBriefCalls struct{ m *Modules }

func (a jobBriefCalls) Tagged(ctx context.Context, tx pgx.Tx, companyID string, noteIDs []string) ([]jobs.BriefCall, error) {
	var with []string
	if companyID != "" {
		ids, err := a.m.Contacts.IDsOfCompany(ctx, tx, companyID)
		if err != nil {
			return nil, err
		}
		with = ids
	}
	tagged, err := a.m.Notes.JobBriefs(ctx, tx, with, noteIDs)
	if err != nil || len(tagged) == 0 {
		return nil, err
	}
	ids := make([]string, len(tagged))
	for i, n := range tagged {
		ids[i] = n.SubjectID
	}
	people, err := a.m.Contacts.Briefs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	out := make([]jobs.BriefCall, 0, len(tagged))
	for _, n := range tagged {
		who, ok := people[n.SubjectID]
		if !ok {
			continue // in the Bin, and so are their calls
		}
		out = append(out, jobs.BriefCall{
			NoteID: n.ID, Kind: n.Kind, Body: n.Body, Sensitive: n.Sensitive, AuthorName: n.AuthorName, CreatedAt: n.CreatedAt, EditedAt: n.EditedAt,
			Mentions: briefPeople(n.Mentions), Attendees: briefPeople(n.Attendees),
			ContactID: n.SubjectID, ContactName: who.Name, ContactTitle: who.Title, CompanyID: who.CompanyID,
		})
	}
	return out, nil
}

func briefPeople(people []notes.Mention) []jobs.BriefPerson {
	out := make([]jobs.BriefPerson, len(people))
	for i, p := range people {
		out[i] = jobs.BriefPerson{ID: p.UserID, Name: p.Name}
	}
	return out
}

// callKinds are the calls that can be a job brief, as matching names them.
var callKinds = map[string]string{"bd_call": "Business development call", "update_call": "Update call", notes.KindClientMeeting: "Client meeting"}

// brief is a job's brief as its possible candidates are looked for and the AI
// reads it: the calls chosen for it, newest first, without contact details,
// pay, fees and names. It is the same whoever asks, so it is read as the
// company: a call marked sensitive is never in it, nor one with a contact in
// the Bin.
func (a matchingJobs) brief(ctx context.Context, tx pgx.Tx, jobID string) (out []matching.BriefCall, err error) {
	ids, err := a.m.Jobs.JobBriefNotes(ctx, tx, jobID)
	if err != nil || len(ids) == 0 {
		return nil, err
	}
	tenantID, err := database.TenantOf(ctx, tx)
	if err != nil {
		return nil, err
	}
	err = database.AsSystem(ctx, tx, tenantID, func() error {
		calls, err := jobBriefCalls{a.m}.Tagged(ctx, tx, "", ids)
		if err != nil {
			return err
		}
		calls = slices.DeleteFunc(calls, func(c jobs.BriefCall) bool { return c.Sensitive })
		var written []string
		for _, c := range calls {
			said := notes.SummaryText(c.Body)
			written = append(written, assistant.WrittenNames(said)...)
			out = append(out, matching.BriefCall{When: callKinds[c.Kind] + ", " + c.CreatedAt.In(a.zone).Format("2 January 2006"), Said: said})
		}
		// Candidates and other contacts HyPlug knows by the whole name written there.
		known, err := assistantDesk{a.m}.Written(ctx, tx, written)
		if err != nil {
			return err
		}
		for i, c := range calls {
			out[i].Text = withoutNames(out[i].Said, whoWasOn(c), slices.Collect(maps.Values(known)))
		}
		return nil
	})
	return out, err
}

// nameRemoved stands where a name was, as "[phone removed]" where a number was.
const nameRemoved = "[name removed]"

// whoWasOn are the names of those on a call: the contact, who wrote it up,
// who joined and who is tagged in it.
func whoWasOn(c jobs.BriefCall) []string {
	names := []string{c.ContactName, c.AuthorName}
	for _, p := range append(slices.Clone(c.Attendees), c.Mentions...) {
		names = append(names, p.Name)
	}
	return names
}

// withoutNames takes people's names out of what was said: of those on the
// call, also in small letters, and of others HyPlug knows. Whole names go
// first, the longest before one within it: "Dana Lim Mei Ling" before "Dana
// Lim", and before the "Mei" who was on the call. A contact saved as "HR
// Manager" for want of a name, or a candidate a badly read CV called "Finance
// Manager", is no person's name: its words are what the client asks for.
func withoutNames(said string, on, others []string) string {
	people := func(names ...string) []redact.Identity {
		names = slices.DeleteFunc(names, matching.NotAPerson)
		slices.SortFunc(names, func(a, b string) int { return cmp.Or(len(b)-len(a), strings.Compare(a, b)) })
		var out []redact.Identity
		for _, name := range slices.Compact(names) {
			out = append(out, redact.IdentityOf(name, "", ""))
		}
		return out
	}
	for _, id := range people(slices.Concat(on, others)...) {
		said = redact.Identity{Full: id.Full}.ReplaceNames(said, nameRemoved, true)
	}
	for _, id := range people(slices.Clone(on)...) {
		said = id.ReplaceNames(said, nameRemoved, true)
	}
	for _, id := range people(slices.Clone(others)...) {
		said = id.ReplaceNames(said, nameRemoved, false)
	}
	return said
}
