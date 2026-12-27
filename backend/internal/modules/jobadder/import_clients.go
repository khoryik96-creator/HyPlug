package jobadder

// Part 2's companies and contacts: each is the HyPlug company or contact it
// already is by the duplicate rules' exact keys (a company's website or
// name, a contact's email or their name at the company; never a
// lookalike), left as it is, else one made from it, marked as from
// JobAdder. Either way it is found or made once: a later run keeps the
// newer extraction in the archive and leaves the HyPlug record alone. One
// found in HyPlug's Bin is not used and none is made beside it: it stays in
// the archive with what hangs off it until restored, and a later run brings
// them in then. One left out of Make live (00348) is not read by a release,
// nor made by the name what hangs off it gives: that waits with it (held),
// and only a release makes live what waits, never an import.

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

var (
	companiesQuery = recordsQuery("companies", routeCompany, routeCompanies)
	contactsQuery  = recordsQuery("contacts", routeContact, routeContacts, routeCompanyContacts)
)

func (im *importer) companies(ctx context.Context) error {
	return im.eachRecord(ctx, "companies", companiesQuery, im.writeCompanies)
}

// writeCompanies writes a batch of companies (an import's, or a release's).
func (im *importer) writeCompanies(ctx context.Context, tx pgx.Tx, batch []rec) error {
	q := store.New(tx)
	var added, matched []string
	for _, r := range batch {
		if r.unchanged() {
			im.counts.Companies.Unchanged++
			continue
		}
		out := outcome{}
		if r.old != nil && r.old.TargetID != nil { // found or made by an earlier run: left as it is
			out.target, out.matchedBy = r.old.TargetID, ptr(r.old.MatchedBy)
			im.counts.Companies.Unchanged++
		} else if im.hold || r.waitsStill(im) {
			out.leftOut = Held
			r.countWaiting(&im.counts.Companies.Held, &im.counts.Companies.LeftOut)
		} else {
			c := ReadCompany(r.read)
			id, by, err := im.company(ctx, tx, c, r.jobadderID)
			if err != nil {
				return err
			}
			switch by {
			case InBin:
				out.leftOut = InBin
				im.companyInBin[r.jobadderID] = true
			case "":
				out.target = &id
				added = append(added, id)
			default:
				out.target, out.matchedBy = &id, by
				matched = append(matched, id)
			}
		}
		if _, err := im.keep(ctx, q, "companies", r, out); err != nil {
			return err
		}
	}
	return im.audited(ctx, tx, "jobadder.companies_imported", map[string][]string{"added": added, "matched": matched})
}

// company finds or makes the company (and counts it).
func (im *importer) company(ctx context.Context, tx pgx.Tx, c Company, jobadderID string) (string, string, error) {
	id, by, err := im.s.deps.Clients.Company(ctx, tx, companyIn(c, jobadderID))
	if err != nil {
		return "", "", fmt.Errorf("company %s: %w", jobadderID, err)
	}
	switch by {
	case "":
		im.counts.Companies.Added++
	case InBin:
		im.counts.Companies.InBin++
	default:
		im.counts.Companies.Matched++
	}
	return id, by, nil
}

// companyIn is a company as the companies module takes it.
func companyIn(c Company, jobadderID string) CompanyIn {
	name := "JobAdder company " + jobadderID // a company must have a name
	if c.Name != nil {
		name = cut(*c.Name, 200)
	}
	return CompanyIn{Name: name, Website: c.Website, Phone: c.Phone, CreatedAt: c.CreatedAt, LinkedinURL: c.LinkedinURL, Industry: c.Industry,
		Size: c.Size, Address: c.Address, City: c.City, Country: c.Country, About: c.About}
}

// atCompany is the company a reference (a contact's, a job's) is put on:
// its HyPlug id, or why there is none ("" with neither: it is not in
// HyPlug and nothing names it).
type atCompany struct {
	id    string
	inBin bool // in HyPlug's Bin (found there now, or found or made by an earlier run and binned since): nothing is put on it
	waits bool // left out of Make live, or waiting itself: what hangs off it waits too
	aside bool // it waits as it is left out
}

// companyOf is the HyPlug company of a reference: the one its record was,
// the one in HyPlug someone chose for it, else (JobAdder gave no record of
// it) the one its name finds or makes, kept as its record. known: those
// looked up by this batch.
func (im *importer) companyOf(ctx context.Context, tx pgx.Tx, q *store.Queries, ref Ref, known map[string]atCompany) (atCompany, error) {
	if ref.ID == "" {
		return atCompany{}, nil
	}
	if im.companyInBin[ref.ID] {
		return atCompany{inBin: true}, nil
	}
	at, ok := known[ref.ID]
	if ok {
		return at, nil
	}
	var err error
	if ref.InHyPlug() {
		at, err = im.companyLive(ctx, tx, ref.ID)
	} else {
		at, err = im.companyGiven(ctx, tx, q, ref)
	}
	if err != nil {
		return atCompany{}, err
	}
	if at.inBin {
		im.companyInBin[ref.ID] = true
	} else if at.id != "" || at.waits {
		known[ref.ID] = at
	}
	return at, nil
}

// companyLive is a company in HyPlug: one JobAdder's was made live as, or
// one someone put a waiting record on.
func (im *importer) companyLive(ctx context.Context, tx pgx.Tx, id string) (atCompany, error) {
	binned, err := im.s.deps.Bin.InBin(ctx, tx, []string{id})
	if err != nil || binned[id] {
		return atCompany{inBin: binned[id]}, err
	}
	there, err := im.s.deps.Clients.CompaniesNamed(ctx, tx, []string{id})
	if err != nil || len(there) == 0 { // deleted for good since (one merged is the one kept: MoveCompany)
		return atCompany{}, err
	}
	return atCompany{id: id}, nil
}

// companyGiven is a company as JobAdder's records give it.
func (im *importer) companyGiven(ctx context.Context, tx pgx.Tx, q *store.Queries, ref Ref) (atCompany, error) {
	rows, err := q.JobadderRecordsNamed(ctx, store.JobadderRecordsNamedParams{Entity: "companies", JobadderIds: []string{ref.ID}})
	if err != nil {
		return atCompany{}, err
	}
	c := Company{Name: ref.Name}
	var old *store.JobadderRecordsNamedRow
	if len(rows) > 0 {
		old = &rows[0]
		if old.TargetID != nil {
			return im.companyLive(ctx, tx, *old.TargetID)
		}
		if ptr(old.LeftOut) == Held {
			return atCompany{waits: true, aside: old.SetAside}, nil
		}
		if own := ReadCompany([]byte(old.Record)); own.Name != nil { // found in the Bin before: as it is there now
			c = own
		}
	} else if ref.Name != nil {
		aside, err := q.JobadderCompanyNamesSetAside(ctx, []string{*ref.Name})
		if err != nil || len(aside) > 0 {
			return atCompany{waits: len(aside) > 0, aside: len(aside) > 0}, err
		}
	}
	if c.Name == nil {
		return atCompany{}, nil
	}
	id, by, err := im.company(ctx, tx, c, ref.ID)
	if err != nil {
		return atCompany{}, err
	}
	out := outcome{target: &id, matchedBy: by}
	if by == InBin { // kept once as such (one kept before is left as it is)
		out = outcome{leftOut: InBin}
	}
	if old == nil {
		_, err = im.keep(ctx, q, "companies", rec{jobadderID: ref.ID, raw: ref.Raw, kept: ref.Raw, sha: sha256Hex(ref.Raw)}, out)
	} else if by != InBin {
		err = q.PutJobadderRecordLive(ctx, store.PutJobadderRecordLiveParams{ID: old.ID, TargetID: id, MatchedBy: opt(by), ImportID: im.run})
	}
	if err != nil || by == InBin {
		return atCompany{inBin: by == InBin}, err
	}
	how := "added"
	if by != "" {
		how = "matched"
	}
	return atCompany{id: id}, im.audited(ctx, tx, "jobadder.companies_imported", map[string][]string{how: {id}})
}

func (im *importer) contacts(ctx context.Context) error {
	return im.eachRecord(ctx, "contacts", contactsQuery, im.writeContacts)
}

// writeContacts writes a batch of contacts (an import's, or a release's).
func (im *importer) writeContacts(ctx context.Context, tx pgx.Tx, batch []rec) error {
	q := store.New(tx)
	known := map[string]atCompany{}
	var added, matched []string
	c := &im.counts.Contacts
	buckets, err := im.contactBuckets(ctx, q, batch)
	if err != nil {
		return err
	}
	for _, r := range batch {
		if r.unchanged() {
			c.Unchanged++
			continue
		}
		out := outcome{}
		bucket, scored := "", false
		if r.old != nil {
			bucket, scored = buckets[r.old.ID]
		}
		switch {
		case r.old != nil && r.old.TargetID != nil:
			out.target, out.matchedBy = r.old.TargetID, ptr(r.old.MatchedBy)
			c.Unchanged++
		case im.triage != nil && scored && !im.triage[bucket], // a bucket this release leaves in the archive
			im.triage == nil && !im.releasing && r.old != nil && r.old.LeftOut != nil && *r.old.LeftOut == Triaged: // only a release brings them in
			out.leftOut = Triaged
			r.countWaiting(&c.Triaged, &c.LeftOut)
		case im.hold || r.waitsStill(im):
			out.leftOut = Held
			r.countWaiting(&c.Held, &c.LeftOut)
		default:
			ct := ReadContact(r.read)
			at, err := im.companyOf(ctx, tx, q, ct.Company, known)
			if err != nil {
				return err
			}
			id, by := "", ""
			if at.id != "" {
				id, by, err = im.contact(ctx, tx, at.id, ct, r.jobadderID)
				if err != nil {
					return err
				}
			}
			switch {
			case at.waits: // their company is left out: they wait with it
				out.leftOut = Held
				im.countWaitingWith(at.aside, &c.Held, &c.LeftOutWith)
			case at.inBin || by == InBin: // they or their company in HyPlug's Bin: until restored
				out.leftOut = InBin
				c.InBin++
			case id == "":
				out.leftOut = NoCompany
				c.NoCompany++
			case by == "":
				out.target = &id
				added = append(added, id)
				c.Added++
			default:
				out.target, out.matchedBy = &id, by
				matched = append(matched, id)
				c.Matched++
			}
		}
		if out.target != nil && im.releasing {
			if im.nowLive == nil {
				im.nowLive = map[string]bool{}
			}
			im.nowLive[r.jobadderID] = true
		}
		if _, err := im.keep(ctx, q, "contacts", r, out); err != nil {
			return err
		}
	}
	return im.audited(ctx, tx, "jobadder.contacts_imported", map[string][]string{"added": added, "matched": matched})
}

// contact finds or makes the contact at their company ("" when the company
// is no longer in HyPlug).
func (im *importer) contact(ctx context.Context, tx pgx.Tx, companyID string, ct Contact, jobadderID string) (string, string, error) {
	in := contactIn(companyID, ct, jobadderID)
	var id, by string
	err := pgx.BeginFunc(ctx, tx, func(sp pgx.Tx) error { // a company merged or deleted since: left out, not the run
		var err error
		id, by, err = im.s.deps.Clients.Contact(ctx, sp, in)
		return err
	})
	if isGone(err) {
		return "", "", nil
	}
	if err != nil {
		return "", "", fmt.Errorf("contact %s: %w", jobadderID, err)
	}
	return id, by, nil
}

// contactIn is a contact as the contacts module takes them.
func contactIn(companyID string, ct Contact, jobadderID string) ContactIn {
	first, last := ct.FirstName, ct.LastName
	if first == "" && last == "" {
		first = "JobAdder contact " + jobadderID // a contact must have a name
	}
	return ContactIn{CompanyID: companyID, FirstName: first, LastName: last, Title: ct.Title, Email: ct.Email, Phone: ct.Phone,
		Mobile: ct.Mobile, CreatedAt: ct.CreatedAt}
}

// isGone reports a write refused because a record it names is gone.
func isGone(err error) bool {
	var pg *pgconn.PgError
	return errors.As(err, &pg) && pg.Code == "23503"
}

// contactBuckets are the health buckets of a batch's archive contacts (1.226.0), by record id;
// none when no release with triage is running and none is left out by triage.
func (im *importer) contactBuckets(ctx context.Context, q *store.Queries, batch []rec) (map[string]string, error) {
	var ids []string
	for _, r := range batch {
		if r.old != nil && r.old.TargetID == nil {
			ids = append(ids, r.old.ID)
		}
	}
	out := map[string]string{}
	if im.triage == nil || len(ids) == 0 {
		return out, nil
	}
	rows, err := q.JobadderContactBuckets(ctx, ids)
	for _, row := range rows {
		out[row.RecordID] = row.Bucket
	}
	return out, err
}
