package jobadder

// The Waiting list's companies (1.271.0): the category each goes into HyPlug
// with, its LinkedIn page and its files, and listing those of one category
// or without a page. A category is read by the rules of domain_company_category.go
// from the agency's own list, so it is worked out here, not in the database.

import (
	"cmp"
	"context"
	"runtime"
	"slices"
	"sync"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// NoCategory is the filter for the companies that go in without a category.
const NoCategory = "none"

// CompaniesFilter narrows the Waiting list's companies ("" and false: all).
type CompaniesFilter struct {
	Category   string // a category's key, or NoCategory
	NoLinkedin bool   // those without a LinkedIn page
}

func (f CompaniesFilter) any() bool { return f != CompaniesFilter{} }

// refused says a filter of companies asked of another kind.
func (f CompaniesFilter) refused(entity string) error {
	var errs apperr.FieldErrors
	if entity == "companies" || !f.any() {
		return nil
	}
	errs.Add("entity", "only companies have a category and a LinkedIn page")
	return errs.Err()
}

// CompanyCounts are how many of a view's companies go in with each category
// (NoCategory: without one), in the agency's order, and how many have no
// LinkedIn page. Each is of those the other filter lets through: what
// choosing it would show.
type CompanyCounts struct {
	Categories []CategoryCount
	NoLinkedin int
}

// CategoryCount is one category's.
type CategoryCount struct {
	Category string
	Count    int
}

// companiesIn are the ids of a view's companies that pass a filter, and the
// view's counts.
func (s *Service) companiesIn(ctx context.Context, tx pgx.Tx, q *store.Queries, leftOut bool, f CompaniesFilter) ([]string, *CompanyCounts, error) {
	rows, err := q.JobadderWaitingCompanies(ctx, leftOut)
	if err != nil {
		return nil, nil, err
	}
	list, err := s.deps.Clients.Categories(ctx, tx)
	if err != nil {
		return nil, nil, err
	}
	ids := make([]string, len(rows))
	for i, r := range rows {
		ids[i] = r.ID
	}
	files, err := companyFilesOf(ctx, tx, ids)
	if err != nil {
		return nil, nil, err
	}
	type read struct {
		category string
		noPage   bool
	}
	all := make([]read, len(rows))
	var wg sync.WaitGroup
	each := len(rows)/runtime.GOMAXPROCS(0) + 1
	for from := 0; from < len(rows); from += each { // a tenth of a millisecond each, and there may be thousands
		wg.Go(func() {
			for i := from; i < min(from+each, len(rows)); i++ {
				c := ReadCompany([]byte(rows[i].Record))
				all[i] = read{cmp.Or(c.CategoryIn(list, namesOf(files[rows[i].ID])), NoCategory), c.LinkedinURL == nil}
			}
		})
	}
	wg.Wait()
	passed, counts, n := []string{}, &CompanyCounts{Categories: []CategoryCount{}}, map[string]int{}
	for i, r := range rows {
		category, noPage := all[i].category, all[i].noPage
		inCategory := f.Category == "" || f.Category == category
		if !f.NoLinkedin || noPage {
			n[category]++
		}
		if inCategory && noPage {
			counts.NoLinkedin++
		}
		if inCategory && (!f.NoLinkedin || noPage) {
			passed = append(passed, r.ID)
		}
	}
	for _, c := range append(list, Category{Key: NoCategory}) {
		if n[c.Key] > 0 {
			counts.Categories = append(counts.Categories, CategoryCount{c.Key, n[c.Key]})
		}
	}
	return passed, counts, nil
}

// companiesAround puts the category and files on a page's companies.
func (s *Service) companiesAround(ctx context.Context, tx pgx.Tx, q *store.Queries, items []Waiting) error {
	var ids []string
	for _, w := range items {
		if w.Entity == "companies" {
			ids = append(ids, w.ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	list, err := s.deps.Clients.Categories(ctx, tx)
	if err != nil {
		return err
	}
	files, err := companyFilesOf(ctx, tx, ids)
	if err != nil {
		return err
	}
	seen, err := filesToSee(ctx, q, ids)
	if err != nil {
		return err
	}
	for i, w := range items {
		if w.Entity != "companies" {
			continue
		}
		items[i].Category = opt(w.company.CategoryIn(list, namesOf(files[w.ID])))
		names := namesOf(seen[w.ID])
		for k, f := range seen[w.ID] {
			items[i].Files = append(items[i].Files, WaitingFile{Name: f.FileName, Section: names[k].Section(), Size: f.SizeBytes})
		}
	}
	return nil
}

// WaitingFile is a record's file as the Waiting list shows it: a company's
// with where it goes among its documents, another's kept with it (ownFiles).
type WaitingFile struct {
	Name, Section string
	Size          int64
}

// aFile is said in place of a file's name to someone who may not see it.
const aFile = "one of its files"

// valuesOf are EditValues with, for a company, the category its record and
// files give it, and what that was read from.
func (s *Service) valuesOf(ctx context.Context, tx pgx.Tx, q *store.Queries, entity, id string, record []byte) (values Edits, from string, err error) {
	values = EditValues(entity, record)
	if entity != "companies" {
		return values, "", nil
	}
	list, err := s.deps.Clients.Categories(ctx, tx)
	if err != nil {
		return nil, "", err
	}
	files, err := companyFilesOf(ctx, tx, []string{id})
	if err != nil {
		return nil, "", err
	}
	names := namesOf(files[id])
	key, from := ReadCompany(record).categoryFrom(list, names)
	values["category"] = Edit{Value: opt(key)}
	if from != "" && slices.ContainsFunc(names, func(f CompanyFile) bool { return f.Name == from }) {
		if seen, err := filesToSee(ctx, q, []string{id}); err != nil {
			return nil, "", err
		} else if len(seen[id]) == 0 {
			from = aFile
		}
	}
	return values, from, nil
}
