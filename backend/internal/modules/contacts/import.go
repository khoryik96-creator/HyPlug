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
	q := store.New(tx)
	email := importedEmail(in)
	if err := q.ShowBinnedContactsForImport(ctx); err != nil { // one in the Bin is seen: none is made beside them
		return "", "", err
	}
	match, err := q.MatchImportedContact(ctx, store.MatchImportedContactParams{Email: email, CompanyID: in.CompanyID, FullName: in.FirstName + " " + in.LastName})
	if herr := q.HideBinnedContactsAfterImport(ctx); err == nil {
		err = herr
	}
	switch {
	case err == nil:
		found := importMatch(match.ID, match.Binned, match.ByEmail)
		return found.ID, found.By, nil
	case !database.IsNoRows(err):
		return "", "", err
	}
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
	id, err = q.InsertImportedContact(ctx, params)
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

func importMatch(id string, binned, byEmail bool) ImportMatch {
	switch {
	case binned:
		return ImportMatch{By: MatchedInBin}
	case byEmail:
		return ImportMatch{id, "email"}
	}
	return ImportMatch{id, "name"}
}

// MatchImportedContacts says who each of some JobAdder contacts already is
// here, by the rules ImportContact finds them by (CompanyID "": at no company here yet),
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
	want := store.MatchImportedContactsParams{Emails: make([]string, len(ins)), CompanyIds: make([]string, len(ins)), FullNames: make([]string, len(ins))}
	for i, in := range ins {
		if email := importedEmail(in); email != nil {
			want.Emails[i] = *email
		}
		want.CompanyIds[i], want.FullNames[i] = in.CompanyID, in.FirstName+" "+in.LastName
	}
	rows, err := q.MatchImportedContacts(ctx, want)
	if err != nil {
		return out, err
	}
	for _, r := range rows {
		out[r.N-1] = importMatch(r.ID, r.Binned, r.ByEmail)
	}
	return out, nil
}

// ToName is a contact a job waiting in the JobAdder archive can name.
type ToName struct {
	ID, Name string
	Title    *string
}

// ContactsToName are a company's contacts with every word in their name;
// never one in the Bin.
func (m *Module) ContactsToName(ctx context.Context, tx pgx.Tx, companyID string, words []string, limit int) ([]ToName, error) {
	rows, err := store.New(tx).ContactsToName(ctx, store.ContactsToNameParams{CompanyID: companyID, Words: words, MaxRows: int32(limit)}) //nolint:gosec // a small limit
	out := make([]ToName, len(rows))
	for i, r := range rows {
		out[i] = ToName{ID: r.ID, Name: FullName(r.FirstName, r.LastName), Title: r.Title}
	}
	return out, err
}

func cutTo(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}
