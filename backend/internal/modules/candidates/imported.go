package candidates

// Candidates made from imported CVs (intake module): a placeholder named
// after the file, then filled in from the CV once it has been read.

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// HistoryParts names parts of a history: those a CV gave.
type HistoryParts struct{ Work, Education bool }

// FromCV is what a read CV says about someone (any part may be missing).
type FromCV struct {
	FirstName, LastName string
	Profile             Profile // the other fields; FirstName and LastName unused
	History             History
	Gave                HistoryParts // what the same details gave the profile before (UpdateFrom)
}

// PlaceholderName is a candidate's first name while their CV is read: the
// file's name without its extension (e.g. "Siti Aisyah CV").
func PlaceholderName(fileName string) string {
	name := strings.TrimSpace(fileName)
	if i := strings.LastIndex(name, "."); i > 0 {
		name = name[:i]
	}
	name = strings.Join(strings.Fields(strings.NewReplacer("_", " ", "-", " ").Replace(name)), " ")
	if r := []rune(name); len(r) > 100 {
		name = string(r[:100])
	}
	if name == "" {
		name = "Imported CV"
	}
	return name
}

// CreatePlaceholder adds a candidate for an imported file, named after it,
// owned by owner (nil for none), in the caller's transaction. linkedinURL
// ("" for none) is the LinkedIn profile the file was saved from (1.150.0).
func (m *Module) CreatePlaceholder(ctx context.Context, tx pgx.Tx, fileName, source, linkedinURL string, owner *string) (string, error) {
	if m.service.industries != nil {
		if err := m.service.industries.LockIn(ctx, tx); err != nil {
			return "", err
		}
	}
	p := Profile{FirstName: PlaceholderName(fileName), Source: &source}
	changes := map[string]any{"via": "CV import", "source": source}
	if linkedinURL != "" {
		p.LinkedinURL, changes["linkedinUrl"] = &linkedinURL, linkedinURL
	}
	row, err := m.service.insertNew(ctx, tx, p, owner)
	if err != nil {
		return "", err
	}
	return row.ID, audit.Record(ctx, tx, audit.Entry{Action: "candidate.created", EntityType: "candidate", EntityID: row.ID, Changes: changes})
}

// FillFromCV fills an imported candidate in from their CV: the name, and
// every empty field; the work history and education when they have none.
// A CV value the rules refuse (a phone in no known format) is left out. When
// the CV's email belongs to another candidate, the email is not set and
// emailOwner names that candidate (the import then merges into them).
func (m *Module) FillFromCV(ctx context.Context, tx pgx.Tx, id string, cv FromCV) (emailOwner string, err error) {
	if m.service.industries != nil {
		if err := m.service.industries.LockIn(ctx, tx); err != nil {
			return "", err
		}
	}
	q := store.New(tx)
	row, err := q.GetCandidate(ctx, id)
	if err != nil {
		return "", err
	}
	before := fromRow(row).Profile
	fromCV := cv.Profile
	fromCV.Phone = cvPhone(cv.Profile)
	fromCV.Email = nil // set below, once it is known to be nobody else's
	after := fillFromCV(before, fromCV)
	if len(after.Skills) == 0 {
		after.Skills = cv.Profile.Skills
	}
	if strings.TrimSpace(cv.FirstName) != "" {
		after.FirstName, after.LastName = cv.FirstName, cv.LastName
	}
	if e := cv.Profile.Email; e != nil && after.Email == nil {
		lower := strings.ToLower(strings.TrimSpace(*e))
		if err := q.LockCandidateEmail(ctx, lower); err != nil { // as checkEmailsFree
			return "", err
		}
		existing, err := q.FindCandidateIDByEmail(ctx, &lower)
		switch {
		case err == nil && existing != id:
			emailOwner = existing
		case err == nil || database.IsNoRows(err):
			after.Email = e
		default:
			return "", err
		}
	}
	normal, err := keepAllowed(after, before, m.service.phoneRegion)
	if err != nil {
		return "", err
	}
	// A person may have set some while it was read ("Edit anyway"): theirs stay.
	if _, err := guardFromCV(ctx, q, id, "", before, &normal, cv.Profile); err != nil {
		return "", err
	}
	if _, err := q.UpdateCandidate(ctx, updateParams(id, int(row.Version), normal)); err != nil {
		return "", err
	}
	m.service.used.learnAny(normal) // skills read from the CV are suggested at once
	if err := m.service.saveIndustries(ctx, tx, id, normal); err != nil {
		return "", err
	}
	if h, err := loadHistory(ctx, q, id); err != nil {
		return "", err
	} else if len(h.Work) == 0 && len(h.Education) == 0 {
		if clean, errs := NormalizeHistory(cv.History); len(errs) == 0 {
			if err := saveHistory(ctx, q, id, clean); err != nil {
				return "", err
			}
		}
	}
	return emailOwner, audit.Record(ctx, tx, audit.Entry{
		Action: "candidate.filled_from_cv", EntityType: "candidate", EntityID: id,
		Changes: audit.Diff(profileFields(before), profileFields(normal)),
	})
}

// dropField puts a refused field back as it was; false when the field is
// not one a CV fills.
func dropField(p *Profile, before Profile, field string) bool {
	switch {
	case cvText(p, field) != nil:
		*cvText(p, field) = *cvText(&before, field)
	case strings.HasPrefix(field, "noticePeriod"):
		p.NoticePeriod = before.NoticePeriod
	case field == "firstName" || field == "lastName":
		p.FirstName, p.LastName = before.FirstName, before.LastName
	case strings.HasPrefix(field, "skills"):
		p.Skills = before.Skills
	// A CV's email or phone that is the candidate's alternate one stays only
	// the alternate (the same is refused as both): both are put back.
	case field == "altEmail":
		p.Email, p.AltEmail = before.Email, before.AltEmail
	case field == "altPhone":
		p.Phone, p.AltPhone = before.Phone, before.AltPhone
	default:
		return false
	}
	return true
}

// cvPhone is a CV's phone number, read in the country the CV puts the person
// in when it is written without a country code ("Pune, India | 9860470944":
// +919860470944), not the agency's; as written when it is no number there.
func cvPhone(p Profile) *string {
	if p.Phone == nil || p.ResidenceCountry == nil {
		return p.Phone
	}
	if e164, ok := NormalizePhone(*p.Phone, strings.ToUpper(*p.ResidenceCountry)); ok {
		return &e164
	}
	return p.Phone
}

// fillFromCV is FillFrom for a CV: it fills the first email and phone when
// empty, never the alternates. A CV's number written another way
// (012-345 6789 for +60123456789) is not a second number.
func fillFromCV(before, cv Profile) Profile {
	after, _ := FillFrom(before, cv)
	after.AltEmail, after.AltPhone = before.AltEmail, before.AltPhone
	return after
}

// keepAllowed is after normalized, with each field the rules refuse put back
// as it was before. Rounds are bounded: one that puts nothing back, or a
// value refused again and again, ends with the rules' error.
func keepAllowed(after, before Profile, region string) (Profile, error) {
	normal, errs := NormalizeProfile(after, region)
	for round := 0; len(errs) > 0; round++ {
		dropped := false
		for _, e := range errs {
			dropped = dropField(&after, before, e.Field) || dropped
		}
		if !dropped || round == maxDropRounds {
			return Profile{}, errs.Err()
		}
		normal, errs = NormalizeProfile(after, region)
	}
	return normal, nil
}

// maxDropRounds bounds keepAllowed: more than a profile has fields.
const maxDropRounds = 40

// cvText is the text field a CV fills, by its API name; nil for others.
func cvText(p *Profile, field string) **string {
	switch field {
	case "email":
		return &p.Email
	case "phone":
		return &p.Phone
	case "linkedinUrl":
		return &p.LinkedinURL
	case "nationality":
		return &p.Nationality
	case "residenceCountry":
		return &p.ResidenceCountry
	case "industry":
		return &p.Industry
	case "currentTitle":
		return &p.CurrentTitle
	case "currentCompany":
		return &p.CurrentCompany
	case "location":
		return &p.Location
	}
	return nil
}
