package app

// Adapters giving the cvformats module where a CV went out from HyPlug, and
// which email addresses are the agency's own (a formatted CV made earlier
// that showed the candidate's contact details, 1.254.13).

import (
	"cmp"
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companies"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/identity"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/shortlists"
)

// cvUsers names people and tells the agency's own addresses (identity).
type cvUsers struct{ *identity.Module }

// AgencyAddress tells an address of the team, or at its own domain (not a
// free mail service, where candidates have theirs).
func (a cvUsers) AgencyAddress(ctx context.Context, tx pgx.Tx) (func(string) bool, error) {
	team, err := a.TeamAddresses(ctx, tx)
	ours := map[string]bool{}
	for _, address := range team {
		address = strings.ToLower(address)
		ours[address] = true
		if at := strings.LastIndex(address, "@"); at >= 0 && !contacts.PersonalAddress(address) {
			ours[address[at:]] = true
		}
	}
	return func(address string) bool {
		address = strings.ToLower(strings.TrimSpace(address))
		return ours[address] || ours[address[max(strings.LastIndex(address, "@"), 0):]]
	}, err
}

// cvSent finds the client links and emails a CV went out on, and names the
// client of each.
type cvSent struct {
	shortlists *shortlists.Module
	emails     *emails.Module
	jobs       *jobs.Module
	contacts   *contacts.Module
	companies  *companies.Module
}

func (a cvSent) SentOut(ctx context.Context, tx pgx.Tx, cv cvformats.MadeCV, files ...[]byte) ([]cvformats.SentCV, error) {
	links, err := a.shortlists.LinksWithCV(ctx, tx, cv.ID)
	if err != nil {
		return nil, err
	}
	var out []cvformats.SentCV
	for _, l := range links {
		briefs, err := a.jobs.Briefs(ctx, tx, []string{l.JobID})
		if err != nil {
			return nil, err
		}
		client, err := a.company(ctx, tx, briefs[l.JobID].CompanyID)
		if err != nil {
			return nil, err
		}
		out = append(out, cvformats.SentCV{How: "link", At: l.CreatedAt, To: cmp.Or(client, l.EmailedTo, "a client"), OpenedAt: l.OpenedAt, By: l.CreatedBy})
	}
	mailed := emails.CVOut{CandidateID: cv.CandidateID, Files: files, MadeAt: cv.MadeAt, Until: cv.Until}
	if cv.PDF != nil {
		mailed.PDFName = documents.PDFName(cv.FileName)
	}
	mails, err := a.emails.EmailsWithCV(ctx, tx, mailed)
	if err != nil {
		return nil, err
	}
	for _, m := range mails {
		client, err := a.companyOf(ctx, tx, m)
		if err != nil {
			return nil, err
		}
		out = append(out, cvformats.SentCV{How: "email", At: m.At, To: client, By: m.SenderID, Addresses: m.Addresses})
	}
	return out, nil
}

// companyOf is the company of the contact an email went to, "" when HyPlug
// has none for its addresses.
func (a cvSent) companyOf(ctx context.Context, tx pgx.Tx, m emails.FileEmailed) (string, error) {
	var ids []string
	if m.ContactID != nil {
		ids = append(ids, *m.ContactID)
	} else {
		var err error
		if ids, err = a.contacts.IDsByEmails(ctx, tx, m.Addresses); err != nil || len(ids) == 0 {
			return "", err
		}
	}
	briefs, err := a.contacts.Briefs(ctx, tx, ids)
	if err != nil {
		return "", err
	}
	return a.company(ctx, tx, briefs[ids[0]].CompanyID)
}

func (a cvSent) company(ctx context.Context, tx pgx.Tx, id string) (string, error) {
	if id == "" {
		return "", nil // the job or the contact is in the Bin
	}
	names, err := a.companies.Names(ctx, tx, []string{id})
	return names[id], err
}

func (a cvSent) ReplaceCV(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	return a.shortlists.ReplaceCVOnLinks(ctx, tx, fromID, toID)
}
