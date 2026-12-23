package jobadder

// Which waiting records Make live would leave in the archive, and why
// (1.254.0): the release's own rules (companyOf, writeCompanies,
// writeContacts, writeJobs, writePlacements) read ahead for a page of the
// Waiting list, finding what HyPlug has by the same duplicate rules and
// making nothing. A change to those rules is a change here:
// TestJobAdderWaitingListSaysWhatStaysAsTheReleaseLeavesIt compares them.
// What hangs off something left out of Make live (00348) the release leaves
// waiting (held), and the list says CompanyLeftOut or JobLeftOut.
//
// One thing it cannot know is which contacts' buckets will be ticked: a job
// whose contact is in HyPlug's Bin is said to stay, though it goes live
// without them when their bucket is not ticked.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// Why a record is only in the archive (left_out), besides InBin, Held and
// Triaged: a contact or job of no company, a placement of no job, or with
// no start date.
const (
	NoCompany   = "no_company"
	NoJob       = "no_job"
	NoStartDate = "no_start_date"
)

// ahead is what a release would do with the records around a page.
type ahead struct {
	*around
	binned   map[string]bool    // of the HyPlug records they already are
	company  map[string]InPlace // the HyPlug company a JobAdder one would be, by its id
	contact  map[string]InPlace
	refNames map[string]Ref  // the companies named in the page's records and around them, with a name when one gives it
	aside    map[string]bool // names of companies left out, of those JobAdder gave no record of
}

// markStays says why each of a page's records would stay in the archive.
func (s *Service) markStays(ctx context.Context, tx pgx.Tx, q *store.Queries, a *around, items []Waiting) error {
	h := &ahead{around: a, company: map[string]InPlace{}, contact: map[string]InPlace{}, refNames: map[string]Ref{}, aside: map[string]bool{}}
	live := a.hyplugIDs()
	for _, rows := range []map[string]store.JobadderRecordsNamedRow{a.companies, a.contacts, a.jobs} {
		live = append(live, targetsOf(rows)...)
	}
	var err error
	if h.binned, err = s.deps.Bin.InBin(ctx, tx, live); err != nil {
		return err
	}
	if err := h.findCompanies(ctx, tx, q, s.deps.Clients); err != nil {
		return err
	}
	if err := h.findContacts(ctx, tx, s.deps.Clients); err != nil {
		return err
	}
	for i, w := range items {
		switch w.Entity {
		case "companies":
			items[i].InHyPlug = inHyPlug(h.company[w.JobadderID])
		case "contacts":
			items[i].InHyPlug = inHyPlug(h.contact[w.JobadderID])
		}
		if w.SetAt != nil { // left out itself: nothing to say of what Make live would do
			continue
		}
		switch w.Entity {
		case "companies":
			_, items[i].Stays = h.companyStays(Ref{ID: w.JobadderID})
		case "contacts":
			items[i].Stays = h.contactStays(w.JobadderID)
		case "jobs":
			items[i].Stays = h.jobStays(w.JobadderID)
		case "placements":
			items[i].Stays = h.placementStays(w)
		}
	}
	return nil
}

// inHyPlug is the company or contact Make live would use as it is in
// HyPlug (nil: it would make one).
func inHyPlug(found InPlace) *InPlace {
	if found.By == "" || found.By == InBin {
		return nil
	}
	return &found
}

// findCompanies finds what HyPlug has for the companies not live yet, as
// the release would: by their own record, else (JobAdder gave none) by the
// name a contact or job gives, unless a company of that name is left out.
func (h *ahead) findCompanies(ctx context.Context, tx pgx.Tx, q *store.Queries, clients Clients) error {
	see := func(r Ref) {
		if had, ok := h.refNames[r.ID]; r.ID != "" && (!ok || had.Name == nil) {
			h.refNames[r.ID] = r
		}
	}
	for id := range h.companies {
		see(Ref{ID: id})
	}
	for _, r := range h.contacts {
		see(ReadContact([]byte(r.Record)).Company)
	}
	for _, r := range h.jobs {
		see(ReadJob([]byte(r.Record)).Company)
	}
	var ids, names []string
	var ins []CompanyIn
	for id, ref := range h.refNames {
		r, ok := h.companies[id]
		c := Company{Name: ref.Name}
		if own := ReadCompany([]byte(r.Record)); own.Name != nil {
			c = own
		}
		if ref.InHyPlug() || r.TargetID != nil || c.Name == nil && ptr(r.LeftOut) != Held {
			continue
		}
		if !ok {
			names = append(names, *ref.Name)
		}
		ids, ins = append(ids, id), append(ins, companyIn(c, id))
	}
	aside, err := q.JobadderCompanyNamesSetAside(ctx, names)
	if err != nil {
		return err
	}
	for _, n := range aside {
		h.aside[n] = true
	}
	found, err := clients.FindCompanies(ctx, tx, ins)
	if err != nil {
		return err
	}
	for i, id := range ids {
		h.company[id] = found[i]
	}
	return nil
}

// companyStays is companyOf ahead: the HyPlug company of a reference ("":
// one would be made), or why nothing is put on it.
func (h *ahead) companyStays(ref Ref) (id, stays string) {
	if ref.ID == "" {
		return "", NoCompany
	}
	r, given := h.companies[ref.ID]
	if ref.InHyPlug() || r.TargetID != nil { // chosen there, or live
		id = ref.ID
		if r.TargetID != nil {
			id = *r.TargetID
		}
		switch _, there := h.inHyPlug[id]; {
		case h.binned[id]:
			return "", InBin
		case !there: // deleted for good since
			return "", NoCompany
		}
		return id, ""
	}
	if r.SetAside || !given && h.aside[ptr(h.refNames[ref.ID].Name)] {
		return "", CompanyLeftOut
	}
	found, ok := h.company[ref.ID]
	switch {
	case !ok:
		return "", NoCompany // JobAdder gave neither its record nor its name
	case found.By == InBin:
		return "", InBin
	}
	return found.ID, ""
}

// findContacts finds who HyPlug has for the contacts not live yet, at
// their companies.
func (h *ahead) findContacts(ctx context.Context, tx pgx.Tx, clients Clients) error {
	var ids []string
	var ins []ContactIn
	for id, r := range h.contacts {
		if why := ptr(r.LeftOut); r.TargetID != nil || (why != Held && why != Triaged) {
			continue
		}
		c := ReadContact([]byte(r.Record))
		companyID, stays := h.companyStays(c.Company)
		if stays != "" {
			continue
		}
		ids, ins = append(ids, id), append(ins, contactIn(companyID, c, id))
	}
	found, err := clients.FindContacts(ctx, tx, ins)
	if err != nil {
		return err
	}
	for i, id := range ids {
		h.contact[id] = found[i]
	}
	return nil
}

// already is why a record an earlier run dealt with stays (done: it did):
// live but in HyPlug's Bin, or left out then.
func (h *ahead) already(r store.JobadderRecordsNamedRow) (stays string, done bool) {
	if r.TargetID != nil {
		if h.binned[*r.TargetID] {
			return InBin, true
		}
		return "", true
	}
	why := ptr(r.LeftOut)
	return why, why != Held && why != Triaged
}

// contactStays is writeContacts ahead.
func (h *ahead) contactStays(id string) string {
	if h.binned[id] { // chosen in HyPlug, for a job
		return InBin
	}
	r, ok := h.contacts[id]
	if !ok || r.SetAside {
		return "" // a job's contact JobAdder gave no record of, or left out: the job goes live without them
	}
	if stays, done := h.already(r); done {
		return stays
	}
	if _, stays := h.companyStays(ReadContact([]byte(r.Record)).Company); stays != "" {
		return stays
	}
	if h.contact[id].By == InBin {
		return InBin
	}
	return ""
}

// jobStays is writeJobs ahead: its company left out, else that or its
// contact in HyPlug's Bin, else no company.
func (h *ahead) jobStays(id string) string {
	r, ok := h.jobs[id]
	if !ok || r.TargetID != nil && !h.liveJobs[*r.TargetID] && !h.binned[*r.TargetID] { // or made live, and deleted for good since
		return NoJob
	}
	if stays, done := h.already(r); done {
		return stays
	}
	if r.SetAside {
		return JobLeftOut
	}
	j := ReadJob([]byte(r.Record))
	_, stays := h.companyStays(j.Company)
	if stays != CompanyLeftOut && h.contactStays(j.Contact.ID) == InBin {
		return InBin
	}
	return stays
}

// placementStays is writePlacements ahead: its job (or that one's company)
// left out, in the Bin (or waiting on something there), no job that is or
// goes live, else no start date.
func (h *ahead) placementStays(w Waiting) string {
	switch stays := h.jobStays(w.jobRef.ID); {
	case stays == InBin || stays == JobLeftOut || stays == CompanyLeftOut:
		return stays
	case stays != "":
		return NoJob
	case w.Date == nil:
		return NoStartDate
	}
	return ""
}
