package cvformats

// The agency's own ways to be reached, which may stand on a formatted CV: its
// team's email addresses, and what its Word templates say (the general
// address, number and link on its letterhead, at a domain no one may sign in
// with). They are taken out of a CV's text before it is looked through for
// the candidate's.

import (
	"context"
	"io"
	"regexp"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// detailRe is one way to reach someone, as a template or a CV writes it: an
// email address, a link, a messenger name, a number.
var detailRe = regexp.MustCompile(`(?i)` + strings.Join([]string{
	`[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}`,
	`(?:https?://|www\.)[^\s|,;<>()]+`,
	`[a-z0-9\-]+(?:\.[a-z0-9\-]+)*\.[a-z]{2,}/[^\s|,;<>()]+`,
	`@[a-z0-9_.]{4,}`,
	`\(?\+?\(?\d[\d \t\x{a0}().\-–]{5,}\d`,
}, "|"))

var schemeRe = regexp.MustCompile(`^(?:https?://)?(?:www\.)?`)

// plainly is a detail however it is written: a number's digits, a link
// without its https://www.
func plainly(detail string) string {
	if digits := digitsOf(detail); digits != "" && !strings.ContainsFunc(detail, isLatin) {
		return digits
	}
	return strings.TrimRight(schemeRe.ReplaceAllString(strings.ToLower(detail), ""), "/.")
}

func isLatin(r rune) bool { return (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') }

// agencyOwn is how to reach the agency.
type agencyOwn struct {
	address func(email string) bool // the team's, and at its or its templates' own domain
	says    map[string]bool         // what its templates say, plainly
}

// takenOut is a CV's text without the agency's own. What is the candidate's
// stays, even where a template says it (one made from their CV).
func (o agencyOwn) takenOut(text string, who theirs) string {
	return detailRe.ReplaceAllStringFunc(text, func(detail string) string {
		if (o.says[plainly(detail)] || strings.Contains(detail, "@") && o.address(detail)) && !who.isTheirs(detail) {
			return " "
		}
		return detail
	})
}

// isTheirs tells a detail known to be the candidate's.
func (t theirs) isTheirs(detail string) bool {
	return slices.ContainsFunc(redact.Found(detail, t.id), func(kind string) bool { return kind != "name" }) ||
		slices.ContainsFunc(t.handles, func(h string) bool {
			return strings.Contains(strings.ToLower(detail), "/in/"+h) || handleOn(detail, h)
		})
}

// agencyOwn gathers it, in the caller's transaction.
func (s *Service) agencyOwn(ctx context.Context, tx pgx.Tx) (agencyOwn, error) {
	rows, err := store.New(tx).ListTemplates(ctx)
	if err != nil {
		return agencyOwn{}, err
	}
	own := agencyOwn{says: map[string]bool{}}
	var addresses []string
	for _, r := range rows {
		for _, detail := range s.templateSays(ctx, r.StorageKey) {
			own.says[detail] = true
			if at := strings.Index(detail, "@"); at > 0 {
				addresses = append(addresses, detail)
			}
		}
	}
	own.address, err = s.deps.Users.AgencyAddress(ctx, tx, addresses)
	return own, err
}

// templateSays is every way to reach someone a template says, plainly. A
// template's file never changes, so each is read once.
func (s *Service) templateSays(ctx context.Context, key string) []string {
	if said, ok := s.saidOnTemplates.Load(key); ok {
		return said.([]string) //nolint:errcheck // only these are kept there
	}
	contents, err := s.templatePages(key)
	if err != nil { // the CVs are looked through all the same, a letterhead's own address with them
		logx.From(ctx).Warn("a cv template could not be read for the agency's own contact details", "error", err)
		return nil
	}
	said := saidIn(fileText(contents))
	s.saidOnTemplates.Store(key, said)
	return said
}

// saidIn is every way to reach someone a text says, plainly.
func saidIn(text string) []string {
	said := detailRe.FindAllString(text, -1)
	for i, detail := range said {
		said[i] = plainly(detail)
	}
	return said
}

func (s *Service) templatePages(key string) (map[string][]byte, error) {
	f, err := s.files.Open(key)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	data, err := io.ReadAll(f)
	if err != nil {
		return nil, err
	}
	return readPages(data)
}
