package emails

// CVs sent: whose CVs an email carries to someone other than that candidate
// (a client, a hiring manager), kept on the email for each user's activity
// in reports.

import (
	"bytes"
	"context"
	"errors"
	"os"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
)

// CVsSentTo returns the candidates whose CVs are among cvs, each once, less
// those the email goes to (recipients: candidates with an address it is sent
// to). Pure: unit tested.
func CVsSentTo(cvs []CVFile, recipients []string) []string {
	var out []string
	for _, cv := range cvs {
		if cv.CandidateID == "" || slices.Contains(recipients, cv.CandidateID) || slices.Contains(out, cv.CandidateID) {
			continue
		}
		out = append(out, cv.CandidateID)
	}
	return out
}

func (s *Service) recordCVsSent(ctx context.Context, tx pgx.Tx, emailID string, cvs []CVFile, to, cc, bcc []string) error {
	if len(cvs) == 0 {
		return nil
	}
	recipients, err := s.deps.Candidates.IDsByEmails(ctx, tx, slices.Concat(to, cc, bcc))
	if err != nil {
		return err
	}
	ids := CVsSentTo(cvs, recipients)
	if len(ids) == 0 {
		return nil
	}
	return store.New(tx).SetEmailCVCandidates(ctx, store.SetEmailCVCandidatesParams{ID: emailID, CandidateIds: ids})
}

// CVEmailed is a candidate's CV emailed by a user to someone else.
type CVEmailed struct {
	SenderID, CandidateID string
	At                    time.Time
	ApplicationID         *string // the email's job, when written from one
}

// ErrTooManyEmails is returned when a period holds more emails with CVs than
// one read takes (MaxReportEmails): the caller asks for a shorter period.
var ErrTooManyEmails = errors.New("emails: too many CVs emailed in the period")

// MaxReportEmails is the most emails one report read takes (the queries' LIMIT).
const MaxReportEmails = 100000

// CVsEmailed returns the CVs emailed in [from, to) (not failed), one per
// candidate per email, sent by these people (anyone when none), in the
// caller's transaction.
func (m *Module) CVsEmailed(ctx context.Context, tx pgx.Tx, from, to time.Time, by []string) ([]CVEmailed, error) {
	if by == nil {
		by = []string{}
	}
	rows, err := store.New(tx).CVsEmailedBetween(ctx, store.CVsEmailedBetweenParams{FromTime: from, ToTime: to, SenderIds: by})
	if err == nil && len(rows) >= MaxReportEmails {
		return nil, ErrTooManyEmails
	}
	var out []CVEmailed
	for _, r := range rows {
		for _, id := range r.CvCandidateIds {
			out = append(out, CVEmailed{SenderID: r.SentBy, CandidateID: id, At: r.CreatedAt, ApplicationID: r.ApplicationID})
		}
	}
	return out, err
}

// CVOnApplication is a candidate's CV emailed from them on a job (the email's
// application, or a shortlist's).
type CVOnApplication struct {
	ApplicationID string
	At            time.Time
}

// CVsEmailedOnApplications returns the CVs emailed from a candidate on a job
// in [from, to) (not failed), in the caller's transaction.
func (m *Module) CVsEmailedOnApplications(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]CVOnApplication, error) {
	rows, err := store.New(tx).CVEmailsOnApplicationsBetween(ctx, store.CVEmailsOnApplicationsBetweenParams{FromTime: from, ToTime: to})
	if err == nil && len(rows) >= MaxReportEmails {
		return nil, ErrTooManyEmails
	}
	out := make([]CVOnApplication, len(rows))
	for i, r := range rows {
		out[i] = CVOnApplication{ApplicationID: r.ApplicationID, At: r.CreatedAt}
	}
	return out, err
}

// CVEmailedBefore returns those of some applications whose CV was emailed
// from them before an instant (not failed), in the caller's transaction.
func (m *Module) CVEmailedBefore(ctx context.Context, tx pgx.Tx, applicationIDs []string, before time.Time) (map[string]bool, error) {
	out := map[string]bool{}
	if len(applicationIDs) == 0 {
		return out, nil
	}
	ids, err := store.New(tx).ApplicationsCVEmailedBefore(ctx, store.ApplicationsCVEmailedBeforeParams{Ids: applicationIDs, Before: before})
	for _, id := range ids {
		out[id] = true
	}
	return out, err
}

// FileEmailed is an email that carried a file.
type FileEmailed struct {
	SenderID  string
	ContactID *string  // the contact it went to, when it was one
	Addresses []string // everyone it went to, copies too
	At        time.Time
}

// CVOut is a candidate's CV to look for among the emails sent.
type CVOut struct {
	CandidateID string
	Files       [][]byte // the CV's file, and its PDF copy
	// PDFName is its PDF copy's, from MadeAt Until another took its place: the
	// copy may have been made again since it was emailed ("": it has none).
	PDFName       string
	MadeAt, Until time.Time
}

// EmailsWithCV returns the emails sent from HyPlug that carried a CV, its
// files told byte for byte (attached from the ATS, or downloaded and attached
// again) or its PDF copy by name, the oldest first, in the caller's
// transaction.
func (m *Module) EmailsWithCV(ctx context.Context, tx pgx.Tx, cv CVOut) ([]FileEmailed, error) {
	sizes := make([]int32, 0, len(cv.Files))
	for _, f := range cv.Files {
		sizes = append(sizes, int32(len(f))) //nolint:gosec // an attachment is at most 10 MB
	}
	rows, err := store.New(tx).EmailsWithCVFile(ctx, store.EmailsWithCVFileParams{
		Sizes: sizes, CandidateID: cv.CandidateID, PdfName: cv.PDFName, MadeAt: cv.MadeAt, Until: cv.Until,
	})
	if err != nil {
		return nil, err
	}
	var out []FileEmailed
	seen := map[string]bool{}
	for _, r := range rows {
		if seen[r.ID] {
			continue
		}
		if !r.Named {
			data, err := m.service.read(r.StorageKey)
			if err != nil && !errors.Is(err, os.ErrNotExist) {
				return nil, err
			}
			if err != nil || !slices.ContainsFunc(cv.Files, func(f []byte) bool { return bytes.Equal(f, data) }) {
				continue
			}
		}
		seen[r.ID] = true
		out = append(out, FileEmailed{SenderID: r.SentBy, ContactID: r.ContactID, Addresses: r.Addresses, At: r.At})
	}
	slices.SortStableFunc(out, func(a, b FileEmailed) int { return a.At.Compare(b.At) })
	return out, nil
}
