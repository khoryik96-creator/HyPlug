package emails

// CVs sent: whose CVs an email carries to someone other than that candidate
// (a client, a hiring manager), kept on the email for each user's activity
// in reports.

import (
	"bytes"
	"context"
	"errors"
	"math"
	"os"
	"slices"
	"sync"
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
	MadeAt    time.Time // when it was written: At, but for one that waited to be sent
}

// CVOut is a candidate's CV to look for among the emails sent.
type CVOut struct {
	ID, CandidateID string
	Sizes           []int64                  // of its file, and of its PDF copy
	Files           []func() ([]byte, error) // reads them (one that cannot be read tells of no email)
	// PDFName is its PDF copy's, from MadeAt Until another took its place: the
	// copy may have been made again since it was emailed ("": it has none).
	PDFName       string
	MadeAt, Until time.Time
}

// carried tells whether an attachment is the CV: its PDF copy by name while it
// was the candidate's CV, or one of its files byte for byte (data reads the
// attachment's), attached from the ATS, or downloaded and attached again.
func (cv CVOut) carried(a store.AttachmentsLikeCVsRow, data func() ([]byte, error)) (bool, error) {
	if cv.PDFName != "" && a.FileName == cv.PDFName && slices.Contains(a.CvCandidateIds, cv.CandidateID) && !a.CreatedAt.Before(cv.MadeAt) && a.CreatedAt.Before(cv.Until) {
		return true, nil
	}
	if !slices.Contains(cv.Sizes, int64(a.SizeBytes)) {
		return false, nil
	}
	attached, err := data()
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	return slices.ContainsFunc(cv.Files, func(read func() ([]byte, error)) bool {
		file, unread := read()
		return unread == nil && len(file) > 0 && bytes.Equal(file, attached)
	}), err
}

// EmailsWithCVs returns the emails sent from HyPlug since a moment that
// carried some CVs, by the CV's id, the oldest first, in the caller's
// transaction.
func (m *Module) EmailsWithCVs(ctx context.Context, tx pgx.Tx, cvs []CVOut, since time.Time) (map[string][]FileEmailed, error) {
	like := store.AttachmentsLikeCVsParams{Since: since, Sizes: []int32{}, PdfNames: []string{}, CandidateIds: []string{}}
	for _, cv := range cvs {
		for _, n := range cv.Sizes {
			like.Sizes = append(like.Sizes, int32(min(n, math.MaxInt32))) //nolint:gosec // bounded
		}
		if cv.PDFName != "" {
			like.PdfNames, like.CandidateIds = append(like.PdfNames, cv.PDFName), append(like.CandidateIds, cv.CandidateID)
		}
	}
	rows, err := store.New(tx).AttachmentsLikeCVs(ctx, like)
	if err != nil {
		return nil, err
	}
	out := map[string][]FileEmailed{}
	seen := map[[2]string]bool{}
	for _, r := range rows {
		data := sync.OnceValues(func() ([]byte, error) { return m.service.read(r.StorageKey) })
		for _, cv := range cvs {
			if seen[[2]string{cv.ID, r.ID}] {
				continue
			}
			carried, err := cv.carried(r, data)
			if err != nil {
				return nil, err
			}
			if carried {
				seen[[2]string{cv.ID, r.ID}] = true
				out[cv.ID] = append(out[cv.ID], FileEmailed{SenderID: r.SentBy, ContactID: r.ContactID, Addresses: r.Addresses, At: r.At, MadeAt: r.CreatedAt})
			}
		}
	}
	for _, found := range out {
		slices.SortStableFunc(found, func(a, b FileEmailed) int { return a.At.Compare(b.At) })
	}
	return out, nil
}
