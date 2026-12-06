package contacts

// Find HR's free email guesses (1.136.0): for each person found, the address
// their colleagues' addresses at this company suggest (first.last@, ...), so a
// work email is tried before an Apollo credit is spent on it.

import (
	"context"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts/internal/store"
)

var (
	nameAside = regexp.MustCompile(`\([^)]*\)|\[[^\]]*\]`)
	// Words before a name that are not part of it: honorifics and titles.
	nameTitles = map[string]bool{
		"dr": true, "mr": true, "mrs": true, "ms": true, "miss": true, "prof": true, "ir": true, "dato": true, "datuk": true,
		"datin": true, "puan": true, "pn": true, "encik": true, "en": true, "cik": true, "hj": true, "hjh": true, "haji": true, "hajah": true,
	}
	// Words that join a person's name to their father's: what follows is the family name.
	nameLinks = map[string]bool{"bin": true, "binti": true, "bt": true, "b": true, "a/l": true, "a/p": true, "s/o": true, "d/o": true}
)

// HRGuessName splits a name as LinkedIn shows it into first and last names for
// an email guess: without what is in brackets or after a comma ("(She/Her)",
// ", CHRP"), titles before it ("Dr", "Dato'", "Tan Sri") and credentials in
// capitals after it; "binti" and the like take the father's name as the last.
func HRGuessName(full string) (first, last string) {
	full = nameAside.ReplaceAllString(full, " ")
	for _, cut := range []string{",", "|", " - ", " – "} {
		full, _, _ = strings.Cut(full, cut)
	}
	words := strings.Fields(full)
	key := func(w string) string { return strings.Trim(strings.ToLower(w), ".'’") }
	for len(words) > 1 {
		if len(words) > 2 && key(words[0]) == "tan" && key(words[1]) == "sri" {
			words = words[2:]
			continue
		}
		if !nameTitles[key(words[0])] {
			break
		}
		// "Dato' Sri", "Datuk Seri": one title.
		if len(words) > 3 && (key(words[0]) == "dato" || key(words[0]) == "datuk") && (key(words[1]) == "sri" || key(words[1]) == "seri") {
			words = words[1:]
		}
		words = words[1:]
	}
	for len(words) > 2 && !allCapitals(words) && credential(words[len(words)-1]) {
		words = words[:len(words)-1]
	}
	for i, w := range words {
		if i > 0 && i < len(words)-1 && nameLinks[key(w)] {
			return strings.Join(words[:i], " "), strings.Join(words[i+1:], " ")
		}
	}
	switch len(words) {
	case 0:
		return "", ""
	case 1:
		return words[0], ""
	}
	return strings.Join(words[:len(words)-1], " "), words[len(words)-1]
}

// allCapitals: a name written in capitals, whose words are names, not credentials.
func allCapitals(words []string) bool {
	for _, w := range words {
		if strings.ToUpper(w) != w {
			return false
		}
	}
	return true
}

// credential is a word like CHRP, SHRM-CP or MBA: two to eight capitals.
func credential(w string) bool {
	letters := 0
	for _, r := range w {
		switch {
		case unicode.IsUpper(r):
			letters++
		case r == '-' || r == '.':
		default:
			return false
		}
	}
	return letters >= 2 && letters <= 8
}

// hrEmailGuesses is, for each person (by place), the address their colleagues'
// addresses suggest, or nil; skip says whose work email HyPlug has already.
// No guess is an address a contact has: their own that bounced, or someone
// else's (it could not be saved on them).
func hrEmailGuesses(ctx context.Context, tx pgx.Tx, companyID string, people []HRPerson, skip func(i int) bool) ([]*EmailGuess, error) {
	out := make([]*EmailGuess, len(people))
	q := store.New(tx)
	rows, err := q.ColleagueAddresses(ctx, store.ColleagueAddressesParams{CompanyID: companyID, ContactID: ""})
	if err != nil || len(rows) < 2 {
		return out, err // a pattern needs two colleagues at least
	}
	colleagues := make([]Person, len(rows))
	for i, r := range rows {
		colleagues[i] = Person{FirstName: r.FirstName, LastName: r.LastName, Email: r.Email}
	}
	var emails []string
	for i, p := range people {
		if skip(i) {
			continue
		}
		first, last := HRGuessName(p.Name)
		if g, ok := GuessEmail(Person{FirstName: first, LastName: last}, colleagues); ok && !PersonalAddress(g.Email) {
			g.Email = strings.ToLower(g.Email)
			out[i] = &g
			emails = append(emails, g.Email)
		}
	}
	if len(emails) == 0 {
		return out, nil
	}
	held, err := q.EmailsInUse(ctx, emails)
	if err != nil {
		return nil, err
	}
	for i, g := range out {
		if g != nil && slices.Contains(held, g.Email) {
			out[i] = nil
		}
	}
	return out, nil
}

// hasWorkEmailHere: the contact who is them, at this company, has a work
// address not known to bounce (no guess, and no Apollo lookup, is needed).
func hasWorkEmailHere(c HRContact, companyID string) bool {
	return c.Kind == HRMatchProfile && c.CompanyID == companyID && c.Email != nil && !PersonalAddress(*c.Email) &&
		(c.EmailCheckStatus == nil || *c.EmailCheckStatus != "invalid")
}
