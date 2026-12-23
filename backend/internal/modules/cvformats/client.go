package cvformats

// Which of a candidate's CVs may go to a client (a client shortlist link),
// and what each one itself shows of them: every CV of theirs, whoever made
// it. The recruiter's form offers these, and making the link takes only
// these: one rule, here.

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/fileprops"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// FormattedFile is one of a candidate's documents, with its file (documents module).
type FormattedFile struct {
	CandidateID, Source, FileName string
	Data                          []byte
}

// CandidateCV is one of a candidate's CVs as stored, with the text read
// from it (documents module).
type CandidateCV struct {
	ID, Source, FileName, ContentType string
	PdfStatus                         *string
	Main                              bool
	CreatedAt                         time.Time
	Text                              string // "" when it was not read
	ReadWhole                         bool   // all of it was read
	File                              func() ([]byte, error)
}

// Contact is an email, phone and LinkedIn profile ("" none).
type Contact struct{ Email, Phone, LinkedIn string }

// How a CV came to be, as the contract spells it.
const (
	KindBlind     = "blind"     // made by HyPlug without the name
	KindFormatted = "formatted" // made by HyPlug with it
	KindEdited    = "edited"    // uploaded, then edited in HyPlug
	KindUploaded  = "uploaded"
)

// ClientCV is a CV of the candidate that may go to a client.
type ClientCV struct {
	CandidateCV
	Kind  string
	Shows ClientShows
	// WithSalary: HyPlug made it with the salary (only for who may see salaries).
	WithSalary bool
	// Checked is false when what it shows could not be checked, or only in
	// part: its text is not read yet, or could not be (a scan), or the file
	// has parts that cannot be looked into (a locked PDF, an old Word file).
	Checked bool
}

// ClientShows is what a CV itself shows of the candidate.
type ClientShows struct{ Name, Email, Phone, LinkedIn, Salary bool }

// with adds the ways to reach the candidate found on it (a messaging link
// counts as their phone: it is one, or as good as one).
func (s ClientShows) with(kinds []api.CvContactKind) ClientShows {
	for _, k := range kinds {
		switch k {
		case api.CvContactKindPhone, api.CvContactKindMessaging:
			s.Phone = true
		case api.CvContactKindEmail:
			s.Email = true
		case api.CvContactKindLinkedin:
			s.LinkedIn = true
		case api.CvContactKindPersonal: // told of CVs already made only (contact_clean.go)
		}
	}
	return s
}

// ClientCVs are a candidate's CVs that may go to a client.
type ClientCVs struct {
	Reference string // names the candidate without their name: "Candidate C-4F2K9Q"
	Items     []ClientCV
	// SalaryHeld are those left out because HyPlug made them with the
	// salary, which the user may not see.
	SalaryHeld []string
}

// ForClient returns the CVs of a candidate that may go to a client, newest
// first (with onlyID, only that one, when it is theirs), in the caller's
// transaction: any of theirs the user may open. Someone who may not see
// documents sends none.
func (m *Module) ForClient(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID, onlyID string) (ClientCVs, error) {
	if !p.Can(api.PermissionDocumentsRead) {
		return ClientCVs{}, apperr.New(api.ErrorCodeFORBIDDEN, "Sending a CV to a client needs permission to see documents.")
	}
	cand, err := m.svc.deps.Candidates.ForCV(ctx, tx, p, candidateID) // NOT_FOUND when the user may not see them
	if err != nil {
		return ClientCVs{}, err
	}
	out := ClientCVs{Reference: "Candidate " + Reference(candidateID)}
	cvs, err := m.svc.deps.Files.CandidateCVs(ctx, tx, candidateID, onlyID)
	if err != nil || len(cvs) == 0 {
		return out, err
	}
	ids := make([]string, len(cvs))
	for i, cv := range cvs {
		ids[i] = cv.ID
	}
	rows, err := store.New(tx).GetFormattedCvs(ctx, ids)
	if err != nil {
		return out, err
	}
	made := make(map[string]store.FormattedCv, len(rows))
	for _, r := range rows {
		made[r.DocumentID] = r
	}
	sent, err := m.svc.deps.Files.ContactsInOwnCVs(ctx, tx, candidateID)
	if err != nil {
		return out, err
	}
	who := theirsOf(cand, sent)
	var agency func(string) bool
	if len(rows) > 0 {
		if agency, err = m.svc.deps.Users.AgencyAddress(ctx, tx); err != nil {
			return out, err
		}
	}
	for _, cv := range cvs {
		row, here := made[cv.ID]
		if row.IncludeSalary && !p.Can(api.PermissionCandidatesCompensationRead) { // said before its file is read (refused to them)
			out.SalaryHeld = append(out.SalaryHeld, cv.ID)
			continue
		}
		item := ClientCV{CandidateCV: cv, Kind: KindUploaded, WithSalary: row.IncludeSalary}
		if here {
			item.Kind = kindOf(row)
		}
		item.Text, item.Checked = allText(cv)
		item.Shows = showsOf(item.Text, who)
		item.Shows.Salary = item.Shows.Salary || row.IncludeSalary
		if here { // HyPlug wrote it: any way to reach someone on it is the candidate's, but for the agency's own
			item.Shows = item.Shows.with(contactsIn(item.Text, who, agency))
		}
		out.Items = append(out.Items, item)
	}
	return out, nil
}

// kindOf is how a CV HyPlug has a record of came to be.
func kindOf(row store.FormattedCv) string {
	switch {
	case row.FromUpload:
		return KindEdited
	case row.Blind:
		return KindBlind
	}
	return KindFormatted
}

// allText is everything a CV says, and whether all of it was looked at: the
// text read from it when it came in, with what that leaves out. A Word file
// is read here as it is now (its page footers, links, notes and deleted
// words, which its PDF copy still prints, are not in its text; one written by
// HyPlug may not have been read yet); of another, what lies behind its pages:
// the address of "Email me", a form's fields. No page is read again, so it is
// quick: a few thousandths of a second a file.
func allText(cv CandidateCV) (string, bool) {
	data, err := cv.File()
	if err != nil { // not there, or not to be opened (logged where it is read)
		return cv.Text, false
	}
	if cv.ContentType != filekind.DOCX {
		beyond, whole := fileprops.Beyond(cv.ContentType, data)
		return cv.Text + "\n" + beyond, cv.ReadWhole && strings.TrimSpace(cv.Text) != "" && whole
	}
	contents, err := readPages(data)
	if err != nil { // not a Word file that opens
		return cv.Text, false
	}
	text := fileText(contents)
	return text, strings.TrimSpace(text) != ""
}

// theirs is what to look for in a candidate's CVs: their name, and every
// email, phone and LinkedIn profile known to be theirs.
type theirs struct {
	id      Identity
	handles []string // of their LinkedIn profiles
}

// theirsOf gathers it: from their profile, and from the CVs they sent, which
// often have an address or a number the profile does not (an agency's own
// version of such a CV shows it too). What only a formatted CV has may be the
// agency's own.
func theirsOf(c Candidate, sent []Contact) theirs {
	out := theirs{id: IdentityOf(c)}
	for _, s := range append([]Contact{{LinkedIn: val(c.LinkedIn)}}, sent...) {
		out.id = out.id.With(s.Email, s.Phone)
		if handle := linkedInHandle(s.LinkedIn); handle != "" {
			out.handles = append(out.handles, handle)
		}
	}
	return out
}

// showsOf is what a CV's text shows of the candidate: anything of theirs, and
// their pay (a figure beside a word for it).
func showsOf(text string, who theirs) ClientShows {
	var out ClientShows
	for _, kind := range redact.Found(text, who.id) {
		switch kind {
		case "name":
			out.Name = true
		case "email":
			out.Email = true
		case "phone":
			out.Phone = true
		}
	}
	lower := strings.ToLower(text)
	out.LinkedIn = slices.ContainsFunc(who.handles, func(h string) bool { return strings.Contains(lower, "/in/"+h) })
	out.Salary = redact.ShowsSalary(text)
	return out
}
