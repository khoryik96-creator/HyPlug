package candidates

// The one duplicate check for an imported file (a CV upload, WhatsApp's and
// Outlook's Import CV, the LinkedIn companion; 1.192.0), once it is read.

import (
	"context"
	"net/mail"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Sender is who sent an imported file: a WhatsApp chat (its name and number)
// or an email's sender (their name and address). Any part may be empty.
type Sender struct{ Name, Phone, Email string }

// SettleCV fills the candidate made for an imported file in from its read
// CV, then asks the one duplicate check who they are, in the caller's
// transaction. Someone already here (the same email or LinkedIn profile, or
// the same phone and a name that agrees) gets the file: the new candidate is
// merged into them, filling only their empty fields. Otherwise the new
// candidate stays, and each candidate with their phone and another name is
// put on the list to review with them. The sender's number and address count
// as the candidate's only when the sender's name agrees with the CV's: they
// are checked too, and fill an empty phone or email (nothing is changed).
// finalID is the candidate the file now belongs to.
func (m *Module) SettleCV(ctx context.Context, tx pgx.Tx, id string, cv FromCV, sender Sender) (finalID string, joined bool, err error) {
	if _, err := m.FillFromCV(ctx, tx, id, cv); err != nil {
		return "", false, err
	}
	in := Incoming{FirstName: strings.TrimSpace(cv.FirstName), LastName: strings.TrimSpace(cv.LastName)}
	if cv.Profile.Email != nil {
		in.Emails = append(in.Emails, *cv.Profile.Email)
	}
	if p := cvPhone(cv.Profile); p != nil {
		in.Phones = append(in.Phones, *p)
	}
	if cv.Profile.LinkedinURL != nil {
		in.LinkedinURL = *cv.Profile.LinkedinURL
	}
	theirs := in.FirstName != "" && SameName(sender.Name, FullName(Profile{FirstName: in.FirstName, LastName: in.LastName}))
	if theirs {
		if sender.Phone != "" {
			in.Phones = append(in.Phones, sender.Phone)
		}
		if sender.Email != "" {
			in.Emails = append(in.Emails, sender.Email)
		}
	}
	match, err := m.service.match(ctx, tx, id, in)
	if err != nil {
		return "", false, err
	}
	finalID = id
	if match.ID != "" {
		if err := m.MergeInto(ctx, tx, match.ID, id); err != nil {
			return "", false, err
		}
		finalID = match.ID
		if err := audit.Record(ctx, tx, joinedEntry(match.ID, match.By, ViaCVImport, map[string]any{"duplicateId": id})); err != nil {
			return "", false, err
		}
	} else if err := m.service.toReview(ctx, tx, id, match.Review, ViaCVImport); err != nil {
		return "", false, err
	}
	if theirs {
		if err := m.service.fillContact(ctx, tx, finalID, sender); err != nil {
			return "", false, err
		}
	}
	return finalID, match.ID != "", nil
}

// fillContact fills a candidate's empty phone and email with the sender's:
// nothing they have is changed, a number they have as their alternate is not
// taken again, and an address another candidate has is not taken.
func (s *Service) fillContact(ctx context.Context, tx pgx.Tx, id string, sender Sender) error {
	q := store.New(tx)
	row, err := q.GetCandidate(ctx, id)
	if err != nil {
		return err
	}
	p := fromRow(row).Profile
	var filled []string
	if phone, ok := NormalizePhone(sender.Phone, s.phoneRegion); ok && p.Phone == nil && (p.AltPhone == nil || *p.AltPhone != phone) {
		p.Phone, filled = &phone, append(filled, "phone")
	}
	email := strings.ToLower(strings.TrimSpace(sender.Email))
	if addr, err := mail.ParseAddress(email); err == nil && addr.Address == email && p.Email == nil && (p.AltEmail == nil || *p.AltEmail != email) {
		_, err := q.OtherCandidateWithEmail(ctx, store.OtherCandidateWithEmailParams{Email: email, SelfID: id})
		switch {
		case database.IsNoRows(err):
			p.Email, filled = &email, append(filled, "email")
		case err != nil:
			return err
		}
	}
	if len(filled) == 0 {
		return nil
	}
	if _, err := q.UpdateCandidate(ctx, updateParams(id, int(row.Version), p)); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{
		Action: "candidate.contact_filled", EntityType: "candidate", EntityID: id, Changes: map[string]any{"filled": filled, "from": "sender"},
	})
}
