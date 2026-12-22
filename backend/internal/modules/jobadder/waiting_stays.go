package jobadder

// Which waiting records Make live would leave in the archive, and why
// (1.254.0): the release's own rules (companyOf, writeCompanies,
// writeContacts, writeJobs, writePlacements) read ahead for a page of the
// Waiting list, finding what HyPlug has by the same duplicate rules and
// making nothing. A change to those rules is a change here:
// TestJobAdderWaitingListSaysWhatStaysAsTheReleaseLeavesIt compares them.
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
	refNames map[string]Ref // the companies named in the page's records and around them, with a name when one gives it
}

// markStays says why each of a page's records would stay in the archive.
func (s *Service) markStays(ctx context.Context, tx pgx.Tx, a *around, items []Waiting) error {
	h := &ahead{around: a, company: map[string]InPlace{}, contact: map[string]InPlace{}, refNames: map[string]Ref{}}
	var live []string
	for _, rows := range []map[string]store.JobadderRecordsNamedRow{a.companies, a.contacts, a.jobs} {
		for _, r := range rows {
			if r.TargetID != nil {
				live = append(live, *r.TargetID)
			}
		}
	}
	var err error
	if h.binned, err = s.deps.Bin.InBin(ctx, tx, live); err != nil {
		return err
	}
	if err := h.findCompanies(ctx, tx, s.deps.Clients); err != nil {
		return err
	}
	if err := h.findContacts(ctx, tx, s.deps.Clients); err != nil {
		return err
	}
	for i, w := range items {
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

// findCompanies finds what HyPlug has for the companies not live yet, as
// the release would: by their own record when it is held, else (JobAdder
// gave none, or an earlier run left it out) by the name a contact or job gives.
func (h *ahead) findCompanies(ctx context.Context, tx pgx.Tx, clients Clients) error {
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
	var ids []string
	var ins []CompanyIn
	for id, ref := range h.refNames {
		r, ok := h.companies[id]
		switch {
		case ok && r.TargetID != nil:
			continue
		case ok && ptr(r.LeftOut) == Held:
			ins = append(ins, companyIn(ReadCompany([]byte(r.Record)), id))
		case ref.Name != nil:
			ins = append(ins, companyIn(Company{Name: ref.Name}, id))
		default:
			continue
		}
		ids = append(ids, id)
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
	if r, ok := h.companies[ref.ID]; ok && r.TargetID != nil {
		if h.binned[*r.TargetID] {
			return "", InBin
		}
		return *r.TargetID, ""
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
	r, ok := h.contacts[id]
	if !ok {
		return "" // a job's contact JobAdder gave no record of: the job goes live without them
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

// jobStays is writeJobs ahead: its company or contact in HyPlug's Bin, else no company.
func (h *ahead) jobStays(id string) string {
	r, ok := h.jobs[id]
	if !ok {
		return NoJob
	}
	if stays, done := h.already(r); done {
		return stays
	}
	j := ReadJob([]byte(r.Record))
	_, stays := h.companyStays(j.Company)
	if stays == InBin || h.contactStays(j.Contact.ID) == InBin {
		return InBin
	}
	return stays
}

// placementStays is writePlacements ahead: its job in the Bin (or waiting
// on something there), no job that is or goes live, else no start date.
func (h *ahead) placementStays(w Waiting) string {
	switch stays := h.jobStays(w.jobRef.ID); {
	case stays == InBin:
		return InBin
	case stays != "":
		return NoJob
	case w.Date == nil:
		return NoStartDate
	}
	return ""
}
