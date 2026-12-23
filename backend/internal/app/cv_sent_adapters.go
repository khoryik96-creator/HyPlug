package app

// Adapters giving the cvformats module where a CV went out from HyPlug, and
// which email addresses are the agency's own (a formatted CV made earlier
// that showed the candidate's contact details, 1.254.13).

import (
	"cmp"
	"context"
	"slices"
	"strings"
	"time"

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

// AgencyAddress tells an address of the team or one of also (the agency's own
// too), or at the domain of one of them (not a free mail service, where
// candidates have theirs).
func (a cvUsers) AgencyAddress(ctx context.Context, tx pgx.Tx, also []string) (func(string) bool, error) {
	team, err := a.TeamAddresses(ctx, tx)
	ours := map[string]bool{}
	for _, address := range slices.Concat(team, also) {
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

func (a cvSent) SentOut(ctx context.Context, tx pgx.Tx, cvs []cvformats.MadeCV, since time.Time) (map[string][]cvformats.SentCV, error) {
	ids, mailed := make([]string, len(cvs)), make([]emails.CVOut, len(cvs))
	for i, cv := range cvs {
		ids[i] = cv.ID
		mailed[i] = emails.CVOut{ID: cv.ID, CandidateID: cv.CandidateID, Sizes: cv.Sizes, Files: []func() ([]byte, error){cv.File}, MadeAt: cv.MadeAt, Until: cv.Until}
		if cv.PDF != nil {
			mailed[i].Files, mailed[i].PDFName = append(mailed[i].Files, cv.PDF), documents.PDFName(cv.FileName)
		}
	}
	links, err := a.shortlists.LinksWithCVs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	clients, err := a.clientsOf(ctx, tx, links)
	if err != nil {
		return nil, err
	}
	out := map[string][]cvformats.SentCV{}
	for id, on := range links {
		for _, l := range on {
			out[id] = append(out[id], cvformats.SentCV{How: "link", At: l.CreatedAt, To: cmp.Or(clients[l.JobID], l.EmailedTo, "a client"), OpenedAt: l.OpenedAt, By: l.CreatedBy})
		}
	}
	mails, err := a.emails.EmailsWithCVs(ctx, tx, mailed, since)
	if err != nil {
		return nil, err
	}
	for id, found := range mails {
		for _, m := range found {
			client, err := a.companyOf(ctx, tx, m)
			if err != nil {
				return nil, err
			}
			out[id] = append(out[id], cvformats.SentCV{How: "email", At: m.At, To: client, By: m.SenderID, Addresses: m.Addresses, MadeAt: m.MadeAt})
		}
	}
	return out, nil
}

// clientsOf names the client of each link's job, by the job's id: none when
// the job is in the Bin.
func (a cvSent) clientsOf(ctx context.Context, tx pgx.Tx, links map[string][]shortlists.CVLink) (map[string]string, error) {
	var jobIDs, companyIDs []string
	for _, on := range links {
		for _, l := range on {
			jobIDs = append(jobIDs, l.JobID)
		}
	}
	briefs, err := a.jobs.Briefs(ctx, tx, jobIDs)
	if err != nil {
		return nil, err
	}
	for _, b := range briefs {
		companyIDs = append(companyIDs, b.CompanyID)
	}
	names, err := a.companies.Names(ctx, tx, companyIDs)
	out := map[string]string{}
	for id, b := range briefs {
		out[id] = names[b.CompanyID]
	}
	return out, err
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
