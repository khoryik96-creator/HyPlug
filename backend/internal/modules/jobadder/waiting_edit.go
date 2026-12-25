package jobadder

// Editing a waiting record (00348): what Make live writes of it, kept beside
// JobAdder's own record (edits), which is never changed. ApplyEdits
// (domain_edits.go) is the one place that puts them into a record. The
// companies and contacts it can be put on are in waiting_choices.go.

import (
	"context"
	"maps"
	"reflect"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// WaitingEdit is a change to a waiting record: the fields set (nil: none),
// and those put back to what JobAdder sent. Version is the one it was read
// with.
type WaitingEdit struct {
	Version int
	Set     map[string]*string
	Reset   []string
}

// oneOfThem is an entity's record in an error.
var oneOfThem = map[string]string{"companies": "company", "contacts": "contact", "jobs": "job", "placements": "placement"}

// changeWaiting makes one change to the Waiting list, in one transaction:
// one at a time for the company, and none while a run is queued or writing
// (nor does one start before the change is kept).
func (s *Service) changeWaiting(ctx context.Context, p authz.Principal, f func(tx pgx.Tx, q *store.Queries) error) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.LockJobadderWaitingChanges(ctx); err != nil {
			return err
		}
		if running, err := q.ActiveJobadderTransferRun(ctx); err != nil || running {
			return orBusy(err)
		}
		if free, err := q.LockJobadderWaiting(ctx); err != nil || !free {
			return orBusy(err)
		}
		return f(tx, q)
	})
}

func orBusy(err error) error {
	if err != nil {
		return err
	}
	return busy()
}

// EditWaiting changes a waiting record's fields, or none of them.
func (s *Service) EditWaiting(ctx context.Context, p authz.Principal, id string, in WaitingEdit) error {
	return s.changeWaiting(ctx, p, func(tx pgx.Tx, q *store.Queries) error {
		r, err := q.GetJobadderWaiting(ctx, id)
		if database.IsNoRows(err) {
			return notThere(ctx, q, id)
		}
		if err != nil {
			return err
		}
		if r.SetAsideAt != nil {
			return apperr.New(api.ErrorCodeJOBADDERNOTWAITING, "This record is left out. Put it back first, then edit it.").WithDetail("count", 1)
		}
		if int(r.EditVersion) != in.Version {
			return editedSince()
		}
		was, err := ReadEdits(r.Edits)
		if err != nil {
			return err
		}
		sent, _, err := s.valuesOf(ctx, tx, q, r.Entity, id, []byte(r.Sent))
		if err != nil {
			return err
		}
		e := editing{s: s, tx: tx, q: q, entity: r.Entity, sent: sent, edits: maps.Clone(was), touched: map[string]bool{}}
		if e.categories, err = s.deps.Clients.Categories(ctx, tx); err != nil {
			return err
		}
		if err := e.apply(ctx, in); err != nil {
			return err
		}
		set, reset := changedFields(r.Entity, was, e.edits)
		if len(set)+len(reset) == 0 {
			return nil
		}
		save := store.EditJobadderWaitingParams{ID: id, Version: r.EditVersion, EditedBy: p.UserID, Edits: e.edits.Kept(),
			ScoredAs: e.edits.ScoredAs(r.Entity, r.RecordSha256)}
		if len(e.edits) > 0 {
			edited, err := ApplyEdits(r.Entity, []byte(r.Sent), e.edits)
			if err != nil {
				return err
			}
			save.EditedRecord = opt(string(edited))
		}
		if n, err := q.EditJobadderWaiting(ctx, save); err != nil || n == 0 {
			if err == nil {
				err = editedSince()
			}
			return err
		}
		return s.audit(ctx, tx, "jobadder.waiting_edited", "jobadder_record", id, map[string]any{"entity": r.Entity, "set": set, "reset": reset})
	})
}

func editedSince() error {
	return apperr.New(api.ErrorCodeCONFLICTSTALEVERSION,
		"Someone else changed this record since you opened it. Nothing was saved. Open it again to see their changes.")
}

// notThere is why a record to edit is not on the Waiting list: it is not
// any more, or it never was.
func notThere(ctx context.Context, q *store.Queries, id string) error {
	kept, err := q.JobadderRecordKept(ctx, id)
	if err != nil {
		return err
	}
	if !kept {
		return apperr.NotFound("JobAdder record waiting")
	}
	return apperr.New(api.ErrorCodeJOBADDERNOTWAITING, "This record is not waiting any more, so it cannot be changed here. Nothing was saved.").
		WithDetail("count", 1)
}

// changedFields are the fields a change set, and those it put back, in the
// form's order (names only: all an audit entry says of them).
func changedFields(entity string, was, now Edits) (set, reset []string) {
	set, reset = []string{}, []string{}
	for _, f := range EditFields(entity) {
		before, had := was[f.Name]
		after, has := now[f.Name]
		switch {
		case has && (!had || !reflect.DeepEqual(before, after)):
			set = append(set, f.Name)
		case had && !has:
			reset = append(reset, f.Name)
		}
	}
	return set, reset
}

// editing is one change to a record being worked out.
type editing struct {
	s       *Service
	tx      pgx.Tx
	q       *store.Queries
	entity  string
	sent    Edits // what JobAdder sent
	edits   Edits // what is changed of it
	touched map[string]bool
	errs    apperr.FieldErrors
	// categories are the agency's company categories: what a company's can be.
	categories []Category
}

// now is a field's value, as edited.
func (e *editing) now(field string) Edit {
	if v, ok := e.edits[field]; ok {
		return v
	}
	return e.sent[field]
}

func (e *editing) apply(ctx context.Context, in WaitingEdit) error {
	if e.fieldsKnown(in); len(e.errs) > 0 {
		return e.errs.Err()
	}
	for _, f := range in.Reset {
		delete(e.edits, f)
		e.touched[f] = true
	}
	e.texts(in.Set)
	if err := e.refs(ctx, in.Set); err != nil {
		return err
	}
	return e.errs.Err()
}

// fieldsKnown refuses fields the kind has not, and one both changed and put back.
func (e *editing) fieldsKnown(in WaitingEdit) {
	known := map[string]bool{}
	for _, f := range EditFields(e.entity) {
		known[f.Name] = true
	}
	unknown := map[string]bool{}
	for f := range in.Set {
		unknown[f] = !known[f]
	}
	for _, f := range in.Reset {
		if _, both := in.Set[f]; both && known[f] {
			e.errs.Add(f, "is both changed and put back")
		}
		unknown[f] = !known[f]
	}
	for f, not := range unknown {
		if not {
			e.errs.Add(f, "is not a field of a "+oneOfThem[e.entity])
		}
	}
}

// texts sets the fields that are not a company or contact, each checked
// with the record as it would be (a name's capitals are its whole name's).
func (e *editing) texts(set map[string]*string) {
	values := map[string]*string{}
	for _, f := range EditFields(e.entity) {
		values[f.Name] = e.now(f.Name).Value
	}
	for f, v := range set {
		if v != nil {
			clean := strings.ReplaceAll(*v, "\x00", "") // PostgreSQL keeps none
			v = &clean
		}
		values[f] = v
	}
	checked, errs := e.checked(values)
	wrong := map[string]string{}
	for _, err := range errs {
		wrong[err.Field] = err.Message
	}
	for _, f := range EditFields(e.entity) {
		if _, ok := set[f.Name]; !ok || isRef(f.Name) {
			continue
		}
		edit, none, why := textEdit(e.entity, f, values[f.Name], checked[f.Name], wrong[f.Name], e.now(f.Name).Value, e.sent[f.Name].Value)
		switch {
		case why != "":
			e.errs.Add(f.Name, why)
		case none:
			delete(e.edits, f.Name)
		default:
			e.edits[f.Name] = edit
		}
		e.touched[f.Name] = true
	}
	_, start := e.edits["startDate"]
	_, end := e.edits["endDate"]
	if (start || end) && (e.touched["startDate"] || e.touched["endDate"]) && len(e.errs) == 0 {
		if f, why := datesRunBackwards(e.now("startDate").Value, e.now("endDate").Value, e.touched["endDate"]); why != "" {
			e.errs.Add(f, why)
		}
	}
}

// checked are the values as HyPlug's own form of the kind would save them,
// and what it says is wrong, by field.
func (e *editing) checked(v map[string]*string) (map[string]*string, apperr.FieldErrors) {
	switch e.entity {
	case "companies":
		c, errs := e.s.deps.Clients.CheckCompany(CompanyIn{Name: ptr(v["name"]), Website: v["website"], Phone: v["phone"], Category: v["category"],
			LinkedinURL: v["linkedinUrl"], Industry: v["industry"], Size: v["size"], Address: v["address"], City: v["city"], Country: v["country"], About: v["about"]})
		errs = append(errs, checkChoices(c, e.categories)...)
		return map[string]*string{"name": opt(c.Name), "website": c.Website, "phone": c.Phone, "category": c.Category, "linkedinUrl": c.LinkedinURL,
			"industry": c.Industry, "size": c.Size, "address": c.Address, "city": c.City, "country": c.Country, "about": c.About}, errs
	case "contacts":
		c, errs := e.s.deps.Clients.CheckContact(ContactIn{FirstName: ptr(v["firstName"]), LastName: ptr(v["lastName"]), Title: v["position"],
			Email: v["email"], Mobile: v["mobile"], Phone: v["phone"]})
		return map[string]*string{"firstName": opt(c.FirstName), "lastName": opt(c.LastName), "position": c.Title, "email": c.Email,
			"mobile": c.Mobile, "phone": c.Phone}, errs
	case "jobs":
		status := ptr(v["status"])
		j, errs := e.s.deps.Jobs.CheckJob(JobIn{Title: ptr(v["title"]), Status: status, Location: v["location"], Description: v["description"]})
		if !jobStatuses[status] {
			errs.Add("status", "must be open, on_hold, filled or closed")
		}
		return map[string]*string{"title": opt(j.Title), "status": opt(j.Status), "location": j.Location, "description": j.Description}, errs
	}
	return checkPlacement(v)
}

var jobStatuses = map[string]bool{"open": true, "on_hold": true, "filled": true, "closed": true}
