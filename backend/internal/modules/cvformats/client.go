package cvformats

// Which of a candidate's CVs may go to a client (a client shortlist link),
// and what each one itself shows of them: every CV of theirs, whoever made
// it. The recruiter's form offers these, and making the link takes only
// these: one rule, here.

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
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
	Email, Phone, LinkedIn            string // the contact details its reading found
}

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
	// part: its text is not read yet, or could not be (a scan).
	Checked bool
}

// ClientShows is what a CV's own text shows of the candidate.
type ClientShows struct{ Name, Email, Phone, LinkedIn, Salary bool }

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
	for _, cv := range cvs {
		row, here := made[cv.ID]
		if row.IncludeSalary && !p.Can(api.PermissionCandidatesCompensationRead) { // said before its file is read (refused to them)
			out.SalaryHeld = append(out.SalaryHeld, cv.ID)
			continue
		}
		item := ClientCV{CandidateCV: cv, Kind: KindUploaded, WithSalary: row.IncludeSalary}
		if here {
			item.Kind = kindOf(row)
			if item.Text, item.ReadWhole, err = m.savedText(ctx, tx, cv); err != nil {
				return out, err
			}
		}
		item.Shows = showsOf(item.CandidateCV, cand)
		item.Shows.Salary = item.Shows.Salary || row.IncludeSalary
		item.Checked = item.ReadWhole && strings.TrimSpace(item.Text) != ""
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

// savedText is the text of a CV HyPlug wrote the file of, from the file
// itself (its headers, footers and links with it), and whether all of it
// was read: the text read from it earlier when the file cannot be.
func (m *Module) savedText(ctx context.Context, tx pgx.Tx, cv CandidateCV) (string, bool, error) {
	f, err := m.svc.deps.Files.FormattedFile(ctx, tx, cv.ID)
	if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeNOTFOUND {
		return cv.Text, false, nil
	}
	if err != nil {
		return "", false, err
	}
	contents, err := readPages(f.Data)
	if err != nil {
		return cv.Text, false, nil //nolint:nilerr // not a Word file that opens
	}
	return fileText(contents), true, nil
}

// showsOf is what a CV's text shows of the candidate: their name, emails,
// phones and LinkedIn profile as on their profile or, in a CV they sent,
// as read from it; and an amount beside a salary word.
func showsOf(cv CandidateCV, c Candidate) ClientShows {
	id := IdentityOf(c)
	links := []string{val(c.LinkedIn)}
	if cv.Source != "formatted" { // what the agency put in a formatted CV may be the agency's own
		id = id.With(cv.Email, cv.Phone)
		links = append(links, cv.LinkedIn)
	}
	var out ClientShows
	for _, kind := range redact.Found(cv.Text, id) {
		switch kind {
		case "name":
			out.Name = true
		case "email":
			out.Email = true
		case "phone":
			out.Phone = true
		}
	}
	lower := strings.ToLower(cv.Text)
	for _, link := range links {
		if handle := linkedInHandle(link); handle != "" && strings.Contains(lower, "/in/"+handle) {
			out.LinkedIn = true
		}
	}
	out.Salary = redact.ShowsSalary(cv.Text)
	return out
}
