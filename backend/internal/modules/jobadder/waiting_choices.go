package jobadder

// The company of a waiting contact or job, and a job's contact, chosen from
// those waiting in the archive or in HyPlug (00342): the choices, and what
// an edit keeps of one: its JobAdder id when it is of the archive, so that
// Make live puts the record on what that becomes, else its HyPlug id.

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// WaitingChoice is a company or contact a waiting record can be put on.
type WaitingChoice struct {
	ID, Name string
	Detail   *string
	InHyPlug bool // else waiting in the archive
}

// maxChoices is how many choices a search gives.
const maxChoices = 20

const notAChoice = "is not one of the companies waiting or in HyPlug"

// WaitingChoices are the companies (kind companies), or the contacts of one
// (company: its choice id), to choose from: those waiting, then those in
// HyPlug, each at least half when both have as many.
func (s *Service) WaitingChoices(ctx context.Context, p authz.Principal, kind, company, search string) ([]WaitingChoice, error) {
	words := WaitingWords(search)
	var waiting, live []WaitingChoice
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		find := store.SearchJobadderWaitingChoicesParams{Entity: kind, Words: words, CompanyRefs: []string{}, RowLimit: maxChoices}
		at := ""
		if kind == "contacts" {
			var errs apperr.FieldErrors
			if company == "" {
				errs.Add("company", "is required")
				return errs.Err()
			}
			e := editing{s: s, tx: tx, q: q}
			of, _, err := e.choice(ctx, "companies", company)
			if err != nil {
				return err
			}
			if of.ID == "" {
				errs.Add("company", notAChoice)
				return errs.Err()
			}
			var ids map[string]bool
			if ids, at, err = e.companyIDs(ctx, of); err != nil {
				return err
			}
			for id := range ids {
				find.CompanyRefs = append(find.CompanyRefs, id)
			}
		}
		rows, err := q.SearchJobadderWaitingChoices(ctx, find)
		if err != nil {
			return err
		}
		for _, r := range rows {
			w := ReadWaiting(kind, r.JobadderID, []byte(r.Record))
			c := WaitingChoice{ID: r.ID, Name: w.Name, Detail: w.Website}
			if kind == "contacts" {
				c.Detail = w.Position
			}
			waiting = append(waiting, c)
		}
		var found []Named
		if kind == "companies" {
			found, err = s.deps.Clients.SearchCompanies(ctx, tx, words, maxChoices)
		} else if at != "" {
			found, err = s.deps.Clients.SearchContacts(ctx, tx, at, words, maxChoices)
		}
		for _, c := range found {
			live = append(live, WaitingChoice{ID: c.ID, Name: c.Name, Detail: c.Detail, InHyPlug: true})
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	some := min(len(waiting), max(maxChoices/2, maxChoices-len(live)))
	return append(waiting[:some:some], live[:min(len(live), maxChoices-some)]...), nil
}

// choice is the company or contact a choice id is, as an edit keeps it (none:
// there is no such one), and whether a record can be put on it: it is
// waiting, or in HyPlug and not in the Bin.
func (e *editing) choice(ctx context.Context, entity, id string) (Edit, bool, error) {
	if !strings.HasPrefix(id, "jar_") {
		found, err := e.named(ctx, entity, id)
		if err != nil || found == nil {
			return Edit{}, false, err
		}
		return Edit{Value: &found.Name, ID: id}, true, nil
	}
	r, err := e.q.JobadderRecordChosen(ctx, store.JobadderRecordChosenParams{ID: id, Entity: entity})
	if database.IsNoRows(err) {
		return Edit{}, false, nil
	}
	if err != nil {
		return Edit{}, false, err
	}
	name := ReadWaiting(entity, r.JobadderID, []byte(r.Record)).Name
	ok := r.Waits
	if r.TargetID != nil {
		found, err := e.named(ctx, entity, *r.TargetID)
		if err != nil {
			return Edit{}, false, err
		}
		ok = found != nil
	}
	return Edit{Value: &name, ID: r.JobadderID}, ok, nil
}

// named is a company or contact in HyPlug (nil: gone, in the Bin, or the
// id of another kind).
func (e *editing) named(ctx context.Context, entity, id string) (*Named, error) {
	look, prefix := e.s.deps.Clients.CompaniesNamed, "comp_"
	if entity == "contacts" {
		look, prefix = e.s.deps.Clients.ContactsNamed, "cont_"
	}
	if !strings.HasPrefix(id, prefix) {
		return nil, nil //nolint:nilnil // no such one, as said above
	}
	found, err := look(ctx, e.tx, []string{id})
	if err != nil || len(found) == 0 {
		return nil, err
	}
	return &found[0], nil
}

// given is the archive's record of a JobAdder id (nil: none).
func (e *editing) given(ctx context.Context, entity, jobadderID string) (*store.JobadderRecordsNamedRow, error) {
	rows, err := e.q.JobadderRecordsNamed(ctx, store.JobadderRecordsNamedParams{Entity: entity, JobadderIds: []string{jobadderID}})
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	return &rows[0], nil
}

// companyIDs are all a contact's record can name as this company: its
// JobAdder ids and its HyPlug id (at; "" when it is not there yet).
func (e *editing) companyIDs(ctx context.Context, company Edit) (ids map[string]bool, at string, err error) {
	ids = map[string]bool{company.ID: true}
	if (Ref{ID: company.ID}).InHyPlug() {
		at = company.ID
	} else {
		r, err := e.given(ctx, "companies", company.ID)
		if err != nil {
			return nil, "", err
		}
		c := Company{Name: company.Value}
		if r != nil {
			at, c = ptr(r.TargetID), ReadCompany([]byte(r.Record))
		}
		if at == "" { // waiting: the one there already that Make live would use
			found, err := e.s.deps.Clients.FindCompanies(ctx, e.tx, []CompanyIn{companyIn(c, company.ID)})
			if err != nil {
				return nil, "", err
			}
			if same := inHyPlug(found[0]); same != nil {
				at = same.ID
			}
		}
	}
	if at == "" {
		return ids, "", nil
	}
	ids[at] = true
	others, err := e.q.JobadderIDsOfCompany(ctx, at)
	for _, id := range others {
		ids[id] = true
	}
	return ids, at, err
}

// worksAt reports whether a contact is one of the company's.
func (e *editing) worksAt(ctx context.Context, contact, company Edit) (bool, error) {
	ids, _, err := e.companyIDs(ctx, company)
	if err != nil {
		return false, err
	}
	live := contact.ID
	if !(Ref{ID: contact.ID}).InHyPlug() {
		r, err := e.given(ctx, "contacts", contact.ID)
		if err != nil || r == nil {
			return false, err
		}
		if ids[ReadContact([]byte(r.Record)).Company.ID] {
			return true, nil
		}
		live = ptr(r.TargetID)
	}
	found, err := e.named(ctx, "contacts", live)
	return found != nil && ids[found.CompanyID], err
}

// refs sets a contact's or job's company, and a job's contact, who must work
// there: a new company empties its contact, unless they do.
func (e *editing) refs(ctx context.Context, set map[string]*string) error {
	for _, f := range EditFields(e.entity) {
		if id, ok := set[f.Name]; ok && isRef(f.Name) {
			if err := e.ref(ctx, f, strings.TrimSpace(ptr(id))); err != nil {
				return err
			}
			e.touched[f.Name] = true
		}
	}
	company, contact := e.now("company"), e.now("contact")
	_, newCompany := e.edits["company"]
	_, newContact := e.edits["contact"]
	if contact.ID == "" || !newCompany && !newContact || !e.touched["company"] && !e.touched["contact"] || len(e.errs) > 0 {
		return nil // no contact, or both as JobAdder sent them
	}
	works, err := e.worksAt(ctx, contact, company)
	switch {
	case err != nil || works:
		return err
	case e.touched["contact"]:
		e.errs.Add("contact", "does not work at that company")
	case newCompany && e.sent["contact"].ID != "":
		e.edits["contact"] = Edit{}
	default: // the company is JobAdder's again, or it sent no contact
		delete(e.edits, "contact")
	}
	return nil
}

// ref sets a company or contact by its choice id ("": none).
func (e *editing) ref(ctx context.Context, f EditField, id string) error {
	if id == "" {
		if f.Required {
			e.errs.Add(f.Name, "is required")
		} else if e.edits[f.Name] = (Edit{}); e.sent[f.Name].ID == "" {
			delete(e.edits, f.Name)
		}
		return nil
	}
	entity := "companies"
	if f.Name == "contact" {
		entity = "contacts"
	}
	to, ok, err := e.choice(ctx, entity, id)
	if err != nil {
		return err
	}
	if same, err := e.isRef(ctx, entity, e.sent[f.Name], id, to); err != nil || same {
		delete(e.edits, f.Name)
		return err
	}
	if same, err := e.isRef(ctx, entity, e.now(f.Name), id, to); err != nil || same {
		return err
	}
	switch {
	case ok:
		e.edits[f.Name] = to
	case f.Name == "contact":
		e.errs.Add(f.Name, "does not work at that company")
	default:
		e.errs.Add(f.Name, notAChoice)
	}
	return nil
}

// isRef reports whether a choice is the one a field has already: by the same
// id, or the HyPlug record its JobAdder one is by now.
func (e *editing) isRef(ctx context.Context, entity string, has Edit, id string, to Edit) (bool, error) {
	if has.ID == "" || has.ID == to.ID || has.ID == id {
		return has.ID != "", nil
	}
	if (Ref{ID: has.ID}).InHyPlug() || strings.HasPrefix(id, "jar_") {
		return false, nil
	}
	r, err := e.given(ctx, entity, has.ID)
	return r != nil && ptr(r.TargetID) == id, err
}
