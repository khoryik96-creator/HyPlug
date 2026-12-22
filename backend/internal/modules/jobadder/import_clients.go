package jobadder

// Part 2's companies and contacts: each is the HyPlug company or contact it
// already is by the duplicate rules' exact keys (a company's website or
// name, a contact's email or their name at the company; never a
// lookalike), left as it is, else one made from it, marked as from
// JobAdder. Either way it is found or made once: a later run keeps the
// newer extraction in the archive and leaves the HyPlug record alone. One
// found in HyPlug's Bin is not used and none is made beside it: it stays in
// the archive with what hangs off it until restored, and a later run brings
// them in then.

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
		} else if im.hold {
			out.leftOut = Held
			im.counts.Companies.Held++
		} else {
			c := ReadCompany(r.raw)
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
	return CompanyIn{Name: name, Website: c.Website, Phone: c.Phone, CreatedAt: c.CreatedAt}
}

// companyOf is the HyPlug company of a reference (a contact's, a job's):
// the one its record was, else (JobAdder gave no record of it) the one its
// name finds or makes, kept as its record. inBin: it is in HyPlug's Bin
// (found there now, or found or made by an earlier run and binned since),
// and nothing is put on it.
func (im *importer) companyOf(ctx context.Context, tx pgx.Tx, q *store.Queries, ref Ref, known map[string]string) (id string, inBin bool, err error) {
	if ref.ID == "" {
		return "", false, nil
	}
	if im.companyInBin[ref.ID] {
		return "", true, nil
	}
	if id, ok := known[ref.ID]; ok {
		return id, false, nil
	}
	rows, err := q.JobadderRecordsByJobadderIDs(ctx, store.JobadderRecordsByJobadderIDsParams{Entity: "companies", JobadderIds: []string{ref.ID}})
	if err != nil {
		return "", false, err
	}
	r := rec{jobadderID: ref.ID, raw: ref.Raw, kept: ref.Raw, sha: sha256Hex(ref.Raw)}
	if len(rows) > 0 {
		if t := rows[0].TargetID; t != nil {
			binned, err := im.s.deps.Bin.InBin(ctx, tx, []string{*t})
			if err != nil {
				return "", false, err
			}
			if binned[*t] {
				im.companyInBin[ref.ID] = true
				return "", true, nil
			}
			known[ref.ID] = *t
			return *t, false, nil
		}
		r.old = &rows[0]
	}
	if ref.Name == nil {
		return "", false, nil
	}
	id, by, err := im.company(ctx, tx, Company{Name: ref.Name}, ref.ID)
	if err != nil {
		return "", false, err
	}
	if by == InBin { // kept once as such (one kept before is left as it is)
		im.companyInBin[ref.ID] = true
		if r.old == nil {
			if _, err := im.keep(ctx, q, "companies", r, outcome{leftOut: InBin}); err != nil {
				return "", false, err
			}
		}
		return "", true, nil
	}
	if _, err := im.keep(ctx, q, "companies", r, outcome{target: &id, matchedBy: by}); err != nil {
		return "", false, err
	}
	known[ref.ID] = id
	how := "added"
	if by != "" {
		how = "matched"
	}
	return id, false, im.audited(ctx, tx, "jobadder.companies_imported", map[string][]string{how: {id}})
}

func (im *importer) contacts(ctx context.Context) error {
	return im.eachRecord(ctx, "contacts", contactsQuery, im.writeContacts)
}

// writeContacts writes a batch of contacts (an import's, or a release's).
func (im *importer) writeContacts(ctx context.Context, tx pgx.Tx, batch []rec) error {
	q := store.New(tx)
	known := map[string]string{}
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
			c.Triaged++
		case im.hold:
			out.leftOut = Held
			c.Held++
		default:
			ct := ReadContact(r.raw)
			companyID, companyInBin, err := im.companyOf(ctx, tx, q, ct.Company, known)
			if err != nil {
				return err
			}
			id, by := "", ""
			if companyID != "" {
				id, by, err = im.contact(ctx, tx, companyID, ct, r.jobadderID)
				if err != nil {
					return err
				}
			}
			switch {
			case companyInBin || by == InBin: // they or their company in HyPlug's Bin: until restored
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
		if out.target != nil && im.releasing && r.old != nil && r.old.LeftOut != nil && *r.old.LeftOut == Triaged {
			if im.untriaged == nil {
				im.untriaged = map[string]bool{}
			}
			im.untriaged[r.jobadderID] = true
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
