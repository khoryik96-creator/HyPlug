package companies

// hp jobadder-import's companies (1.196.0): a JobAdder company is the
// company already here by the duplicate rules' exact keys only (its
// website's address, else its LinkedIn page (1.271.0), else its name in any
// case or accents; never a lookalike), else a new company marked as from JobAdder. The importer runs
// this in its own transaction and audits it; nothing is queued (no website
// reading, no industry pick) and no audit action anything listens for is
// recorded.

import (
	"context"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ImportedCompany is a company as JobAdder wrote it.
type ImportedCompany struct {
	Name           string
	Website, Phone *string
	LinkedinURL    *string // to find it by; FillImported writes it
	CreatedAt      *time.Time
}

var (
	webScheme  = regexp.MustCompile(`(?i)^https?://`) // a web address's key is the same in any case
	keptScheme = regexp.MustCompile(`^https?://`)     // as the database keeps a website: in lower case
)

// MatchedInBin is ImportCompany's matchedBy for a company in HyPlug's Bin
// (id ""): it is not used, and no other is made beside it.
const MatchedInBin = "in_bin"

// ImportCompany is the company a JobAdder company is: matched (matchedBy
// "website", "linkedin" or "name"), made (""), or in the Bin (MatchedInBin).
func (m *Module) ImportCompany(ctx context.Context, tx pgx.Tx, in ImportedCompany) (id, matchedBy string, err error) {
	q := store.New(tx)
	if err := q.ShowBinnedCompaniesForImport(ctx); err != nil { // one in the Bin is seen: none is made beside it
		return "", "", err
	}
	var site *string
	if s := importedSite(in); s != "" {
		site = &s
	}
	match, err := q.MatchImportedCompany(ctx, store.MatchImportedCompanyParams{Website: site, Linkedin: in.LinkedinURL, Name: in.Name})
	if herr := q.HideBinnedCompaniesAfterImport(ctx); err == nil {
		err = herr
	}
	switch {
	case err == nil:
		found := importMatch(match.ID, match.Binned, match.MatchedBy)
		return found.ID, found.By, nil
	case !database.IsNoRows(err):
		return "", "", err
	}
	var website *string
	if in.Website != nil && keptScheme.MatchString(*in.Website) && utf8.RuneCountInString(*in.Website) <= 300 {
		website = in.Website // kept as written when it is a web address HyPlug can hold (HTTPS://… stays in the archive)
	}
	phone := in.Phone
	if phone != nil && utf8.RuneCountInString(*phone) > 40 {
		phone = nil
	}
	id, err = q.InsertImportedCompany(ctx, store.InsertImportedCompanyParams{Name: in.Name, Website: website, Phone: phone, CreatedAt: in.CreatedAt})
	return id, "", err
}

// ImportMatch is what a JobAdder company already is here: By "website",
// "linkedin" or "name", MatchedInBin (ID ""), or "" (none: an import would make it).
type ImportMatch struct{ ID, By string }

func importMatch(id string, binned bool, by string) ImportMatch {
	if binned {
		return ImportMatch{By: MatchedInBin}
	}
	return ImportMatch{id, by}
}

// importedSite is a JobAdder company's website to look for ("": none).
func importedSite(in ImportedCompany) string {
	site := strings.TrimSpace(deref(in.Website))
	if site != "" && !webScheme.MatchString(site) {
		site = "https://" + site // the address alone: its key is the same
	}
	return site
}

// MatchImportedCompanies says what each of some JobAdder companies already
// is here, by the rules ImportCompany finds it by, making none.
func (m *Module) MatchImportedCompanies(ctx context.Context, tx pgx.Tx, ins []ImportedCompany) (out []ImportMatch, err error) {
	q := store.New(tx)
	out = make([]ImportMatch, len(ins))
	if err := q.ShowBinnedCompaniesForImport(ctx); err != nil { // one in the Bin is seen: none is made beside it
		return out, err
	}
	defer func() {
		if herr := q.HideBinnedCompaniesAfterImport(ctx); err == nil {
			err = herr
		}
	}()
	want := store.MatchImportedCompaniesParams{Websites: make([]string, len(ins)), Linkedins: make([]string, len(ins)), Names: make([]string, len(ins))}
	for i, in := range ins {
		want.Websites[i], want.Linkedins[i], want.Names[i] = importedSite(in), deref(in.LinkedinURL), in.Name
	}
	rows, err := q.MatchImportedCompanies(ctx, want)
	if err != nil {
		return out, err
	}
	for _, r := range rows {
		out[r.N-1] = importMatch(r.ID, r.Binned, r.MatchedBy)
	}
	return out, nil
}

// PutOn is a company a record waiting in the JobAdder archive can be put on.
type PutOn struct {
	ID, Name string
	Website  *string
}

// CompaniesToPutOn are the companies with these ids, or (byID false) those
// with every word in their name; never one in the Bin.
func (m *Module) CompaniesToPutOn(ctx context.Context, tx pgx.Tx, byID bool, wanted []string, limit int) ([]PutOn, error) {
	in := store.CompaniesToPutOnParams{ByID: byID, Ids: []string{}, Words: []string{}, MaxRows: int32(limit)} //nolint:gosec // a small limit
	if byID {
		in.Ids = wanted
	} else {
		in.Words = wanted
	}
	rows, err := store.New(tx).CompaniesToPutOn(ctx, in)
	out := make([]PutOn, len(rows))
	for i, r := range rows {
		out[i] = PutOn{ID: r.ID, Name: r.Name, Website: r.Website}
	}
	return out, err
}
