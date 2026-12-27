package companies

// What else JobAdder has of a company (1.271.0), once the import found or
// made it here: its category, LinkedIn page, place, size and industry, in
// what is empty only (what someone wrote here always wins), and its files.
// The importer runs both in its own transaction and audits them; nothing is
// queued, no website is read and no AI picks an industry: LinkedIn's or
// JobAdder's name for it is matched to the agency's list by its words.

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/classification"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/country"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
)

// ImportedDetails is what an import gives a company where it has nothing.
// Industry is another list's word for it (LinkedIn's, JobAdder's).
type ImportedDetails struct {
	Category, Website, LinkedinURL, Industry, Size, Phone, Address, City, Country, About *string
}

// FillImported puts an import's details in what is empty of a company, and
// says which it filled. One that is not a value HyPlug takes is left out.
// ErrNotThere: the company is deleted, or in the Bin.
func (m *Module) FillImported(ctx context.Context, tx pgx.Tx, id string, in ImportedDetails) ([]string, error) {
	s, q := m.service, store.New(tx)
	if s.industries != nil && in.Industry != nil { // before the company's own row, as every change of its industries locks them
		if err := s.industries.LockIn(ctx, tx); err != nil {
			return nil, err
		}
	}
	row, err := q.GetCompany(ctx, id)
	if database.IsNoRows(err) {
		return nil, ErrNotThere
	}
	if err != nil {
		return nil, err
	}
	d := importedValues(in)
	var filled []string
	fill := func(name string, has, gives *string) *string {
		if has != nil || gives == nil {
			return nil
		}
		filled = append(filled, name)
		return gives
	}
	params := store.FillImportedCompanyParams{ID: id,
		Category: fill("category", row.Category, d.Category), Website: fill("website", row.Website, d.Website),
		LinkedinUrl: fill("linkedinUrl", row.LinkedinUrl, d.LinkedinURL), Size: fill("size", row.Size, d.Size),
		Phone: fill("phone", row.Phone, d.Phone), About: fill("about", row.About, d.About)}
	if row.Address == nil && samePlace(row.City, d.City) && samePlace(row.Country, d.Country) { // never half of one place and half of another
		params.Address, params.City, params.Country = fill("address", nil, d.Address), fill("city", row.City, d.City), fill("country", row.Country, d.Country)
	}
	if len(filled) > 0 {
		if err := q.FillImportedCompany(ctx, params); err != nil {
			return nil, err
		}
	}
	industry, err := s.fillImportedIndustry(ctx, tx, q, row, d.Industry)
	if industry {
		filled = append(filled, "industry")
	}
	return filled, err
}

// samePlace says a part of a company's place here is an import's too, or empty.
func samePlace(has, gives *string) bool {
	return has == nil || gives != nil && strings.EqualFold(strings.TrimSpace(*has), *gives)
}

// ErrNotThere is an import's company that is not here to be given anything.
var ErrNotThere = errors.New("the company is deleted or in the Bin")

// importedValues are the details as the company form would save them, each
// on its own: one the form refuses is left out, not the others with it.
func importedValues(in ImportedDetails) Details {
	d, errs := Normalize(Details{Name: "-", Category: in.Category, Website: in.Website, LinkedinURL: in.LinkedinURL, Industry: in.Industry,
		Size: in.Size, Phone: in.Phone, Address: in.Address, City: in.City, Country: in.Country, About: in.About})
	for _, e := range errs {
		switch e.Field {
		case "website":
			d.Website = nil
		case "linkedinUrl":
			d.LinkedinURL = nil
		}
	}
	for v, most := range map[**string]int{&d.Website: 300, &d.LinkedinURL: 300, &d.Phone: 40, &d.Address: 500, &d.City: 100} {
		if *v != nil && len([]rune(**v)) > most {
			*v = nil
		}
	}
	if d.Size != nil && !slices.Contains([]string{"micro", "small", "medium", "large", "enterprise"}, *d.Size) {
		d.Size = nil
	}
	if d.Country != nil && (len(*d.Country) != 2 || country.Code(*d.Country) != *d.Country) {
		d.Country = nil
	}
	if d.About != nil {
		about := clip(*d.About, 4000)
		d.About = &about
	}
	return d
}

// fillImportedIndustry gives a company without an industry the one of the
// agency's list these words name; words that name none are kept as the hint
// a later pick reads.
func (s *Service) fillImportedIndustry(ctx context.Context, tx pgx.Tx, q *store.Queries, row store.Company, words *string) (bool, error) {
	if words == nil || s.industries == nil || row.Industry != nil {
		return false, nil
	}
	chosen, err := s.industries.ReadIn(ctx, tx, "company", row.ID)
	if err != nil || len(chosen.Ids) > 0 {
		return false, err
	}
	version, id, err := s.industries.NamedIn(ctx, tx, *words)
	if err != nil {
		return false, err
	}
	if id == "" {
		hint := clip(*words, 200)
		if row.IndustryHint != nil {
			return false, nil
		}
		return false, q.SetIndustryHint(ctx, store.SetIndustryHintParams{ID: row.ID, IndustryHint: &hint})
	}
	picked := &classification.Selections{CatalogueVersion: version, Ids: []string{id}, PrimaryId: &id}
	summary, err := s.industries.SummaryIn(ctx, tx, picked, nil)
	if err != nil {
		return false, err
	}
	if _, err := s.industries.SaveIn(ctx, tx, "company", row.ID, picked, nil); err != nil {
		return false, err
	}
	return true, q.SetIndustrySummary(ctx, store.SetIndustrySummaryParams{ID: row.ID, Industry: summary})
}

// AddImportedDocument keeps an import's file with a company, in its terms,
// benefits or other documents, in the caller's transaction: its id, and what
// removes the stored file if that rolls back. A file of the same name and
// size there already is that one ("": the file was not taken, it is empty,
// too large or has a virus). Any type is kept: it is only ever downloaded.
func (m *Module) AddImportedDocument(ctx context.Context, tx pgx.Tx, tenantID, companyID, section, fileName string, data []byte) (string, func(), error) {
	s, q := m.service, store.New(tx)
	if len(data) == 0 || len(data) > 1<<30 {
		return "", nil, nil
	}
	size := int32(len(data)) //nolint:gosec // just checked
	id, err := q.SameCompanyDocument(ctx, store.SameCompanyDocumentParams{CompanyID: companyID, FileName: fileName, SizeBytes: size})
	if err == nil || !database.IsNoRows(err) {
		return id, nil, err
	}
	ctype, ok := filekind.Detect(fileName, data)
	if !ok {
		ctype = "application/octet-stream"
	}
	key := tenantID + "/cdoc_" + randomKey()
	if err := s.files.Put(key, data); err != nil {
		if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeFILEINFECTED {
			return "", nil, nil
		}
		return "", nil, err
	}
	undo := func() { _ = s.files.Delete(key) }
	doc, err := q.InsertCompanyDocument(ctx, store.InsertCompanyDocumentParams{CompanyID: companyID, Section: section, FileName: fileName,
		ContentType: ctype, SizeBytes: size, StorageKey: key})
	return doc.ID, undo, err
}
