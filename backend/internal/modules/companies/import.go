package companies

// hp jobadder-import's companies (1.196.0): a JobAdder company is the
// company already here by the duplicate rules' exact keys only (its
// website's address, else its name in any case or accents; never a
// lookalike), else a new company marked as from JobAdder. The importer runs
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
// "website" or "name"), made (""), or in the Bin (MatchedInBin).
func (m *Module) ImportCompany(ctx context.Context, tx pgx.Tx, in ImportedCompany) (id, matchedBy string, err error) {
	q := store.New(tx)
	var site *string
	if in.Website != nil && strings.TrimSpace(*in.Website) != "" {
		s := strings.TrimSpace(*in.Website)
		if !webScheme.MatchString(s) {
			s = "https://" + s // the address alone: its key is the same
		}
		site = &s
	}
	if err := q.ShowBinnedCompaniesForImport(ctx); err != nil { // one in the Bin is seen: none is made beside it
		return "", "", err
	}
	match, err := q.MatchImportedCompany(ctx, store.MatchImportedCompanyParams{Website: site, Name: in.Name})
	if herr := q.HideBinnedCompaniesAfterImport(ctx); err == nil {
		err = herr
	}
	switch {
	case err == nil && match.Binned:
		return "", MatchedInBin, nil
	case err == nil && match.ByWebsite:
		return match.ID, "website", nil
	case err == nil:
		return match.ID, "name", nil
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
