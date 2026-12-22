package contacts

// hp jobadder-import's contacts (1.196.0): a JobAdder contact is the
// contact already here by the duplicate rules' exact keys only (the same
// email in any case, else the same name words at the same company; never a
// lookalike), else a new contact at their company, marked as from JobAdder.
// The importer runs this in its own transaction and audits it; no check of
// the email or LinkedIn is queued, and no mail server is asked (an address
// is marked not checked yet until someone checks it again).

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/personname"
)

// ImportedContact is a contact as JobAdder wrote them, at a company here.
type ImportedContact struct {
	CompanyID                   string
	FirstName, LastName         string
	Title, Email, Phone, Mobile *string
	CreatedAt                   *time.Time
}

// fits is s when it is at most n characters, else nil.
func fits(s *string, n int) *string {
	if s == nil || strings.TrimSpace(*s) == "" || utf8.RuneCountInString(*s) > n {
		return nil
	}
	return s
}

// MatchedInBin is ImportContact's matchedBy for a contact in HyPlug's Bin
// (id ""): they are not used, and no other is made beside them.
const MatchedInBin = "in_bin"

// ImportContact is the contact a JobAdder contact is: matched (matchedBy
// "email" or "name"), made (""), or in the Bin (MatchedInBin).
func (m *Module) ImportContact(ctx context.Context, tx pgx.Tx, in ImportedContact) (id, matchedBy string, err error) {
	found, err := m.MatchImportedContacts(ctx, tx, []ImportedContact{in})
	if err != nil || found[0].By != "" {
		return found[0].ID, found[0].By, err
	}
	email := importedEmail(in)
	// In normal capitals before cutting (a change of case can change the length).
	whole := in.FirstName + " " + in.LastName
	first, last := cutTo(personname.TidyIn(in.FirstName, whole), 100), cutTo(personname.TidyIn(in.LastName, whole), 100)
	if strings.TrimSpace(first) == "" {
		first, last = last, ""
	}
	params := store.InsertImportedContactParams{CompanyID: in.CompanyID, FirstName: first, LastName: last, Title: fits(in.Title, 200),
		Email: email, EmailCheckReasons: []string{}, Phone: fits(in.Phone, 40), Mobile: fits(in.Mobile, 40), CreatedAt: in.CreatedAt}
	if email != nil { // not looked up (no mail server asked for thousands at once): "Check again" does
		status, reasons := EmailUnknown, []string{"imported from JobAdder: not checked yet"}
		if !WellFormedEmail(*email) {
			status, reasons = CheckEmail(*email, MailServerFound)
		}
		params.EmailCheckStatus, params.EmailCheckReasons = &status, reasons
	}
	id, err = store.New(tx).InsertImportedContact(ctx, params)
	return id, "", err
}

// importedEmail is a JobAdder contact's email as HyPlug keeps one (nil: none it can hold).
func importedEmail(in ImportedContact) *string {
	email := fits(in.Email, 254)
	if email == nil {
		return nil
	}
	lower := strings.ToLower(strings.TrimSpace(*email)) // HyPlug keeps addresses in lower case
	return &lower
}

// ImportMatch is who a JobAdder contact already is here: By "email" or
// "name", MatchedInBin (ID ""), or "" (no one: an import would make them).
type ImportMatch struct{ ID, By string }

// MatchImportedContacts says who each of some JobAdder contacts already is
// here, as ImportContact finds them (CompanyID "": at no company here yet),
// making none.
func (m *Module) MatchImportedContacts(ctx context.Context, tx pgx.Tx, ins []ImportedContact) (out []ImportMatch, err error) {
	q := store.New(tx)
	out = make([]ImportMatch, len(ins))
	if err := q.ShowBinnedContactsForImport(ctx); err != nil { // one in the Bin is seen: none is made beside them
		return out, err
	}
	defer func() {
		if herr := q.HideBinnedContactsAfterImport(ctx); err == nil {
			err = herr
		}
	}()
	for i, in := range ins {
		match, err := q.MatchImportedContact(ctx, store.MatchImportedContactParams{Email: importedEmail(in), CompanyID: in.CompanyID,
			FullName: in.FirstName + " " + in.LastName})
		switch {
		case database.IsNoRows(err):
		case err != nil:
			return out, err
		case match.Binned:
			out[i].By = MatchedInBin
		case match.ByEmail:
			out[i] = ImportMatch{match.ID, "email"}
		default:
			out[i] = ImportMatch{match.ID, "name"}
		}
	}
	return out, nil
}

func cutTo(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}
