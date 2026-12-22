package shortlists

// The client's page: no sign-in. The link's token is turned into its company
// (app_client_shortlist_tenant); everything after runs in that company's
// tenant scope as the app. The client sees only what the recruiter put on
// the link, and candidates who withdrew consent since drop off it. It shows
// how to reach whoever made the link: their name, email and phone.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/shortlists/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/fileprops"
)

// Page is what the client sees.
type Page struct {
	AgencyName, JobTitle, Status string
	RecruiterName, Message       *string
	// RecruiterEmail and RecruiterPhone reach whoever made the link (nil
	// once they left the team; the phone, nil when they gave none).
	RecruiterEmail, RecruiterPhone *string
	ExpiresAt                      time.Time
	Candidates                     []PublicCandidate
}

// PublicCandidate is a candidate as the client sees them.
type PublicCandidate struct {
	ID, Label               string
	CVFileName              *string // nil: the CV was deleted or binned since
	Blind                   bool
	Note, Decision, Comment *string
	AnsweredAt              *time.Time
	ChangeableUntil         *time.Time // until when the answer can be taken back
}

func (s *Service) tenant(ctx context.Context, token string) (authz.Principal, string, string, error) {
	hash := HashToken(token)
	row, err := store.New(s.pool).ShortlistTenant(ctx, hash)
	if database.IsNoRows(err) {
		return authz.Principal{}, "", "", apperr.NotFound("shortlist link")
	}
	if err != nil {
		return authz.Principal{}, "", "", err
	}
	return authz.System(row.TenantID), row.TenantName, hash, nil
}

// page builds the client's page; a closed link shows no one.
func (s *Service) page(ctx context.Context, tx pgx.Tx, agency string, row store.ClientShortlist) (Page, error) {
	job, err := s.deps.Jobs.Job(ctx, tx, row.JobID)
	if err != nil {
		return Page{}, err
	}
	now := s.now()
	out := Page{AgencyName: agency, JobTitle: job.Title, Status: Status(row.ExpiresAt, row.RevokedAt, now), Message: row.Message, ExpiresAt: row.ExpiresAt}
	if err := s.recruiter(ctx, tx, row.CreatedBy, &out); err != nil {
		return Page{}, err
	}
	if out.Status != Open {
		out.Message = nil
		return out, nil
	}
	items, err := store.New(tx).ShortlistCandidates(ctx, []string{row.ID})
	if err != nil {
		return Page{}, err
	}
	cvs, err := s.cvNames(ctx, tx, items)
	if err != nil {
		return Page{}, err
	}
	for _, it := range items {
		no, err := s.deps.Consent.DoNotContact(ctx, tx, it.CandidateID)
		if err != nil {
			return Page{}, err
		}
		if no {
			continue
		}
		c := PublicCandidate{
			ID: it.ID, Label: it.Label, Blind: it.Blind, Note: it.Note,
			Decision: it.Decision, Comment: it.Comment, AnsweredAt: it.AnsweredAt, ChangeableUntil: ChangeableUntil(it.AnsweredAt, now),
		}
		if cv, ok := cvs[deref(it.DocumentID)]; ok { // else gone since: only this candidate says so
			name := CVFileName(it.Label, cv.ClientType)
			c.CVFileName = &name
		}
		out.Candidates = append(out.Candidates, c)
	}
	return out, nil
}

// recruiter puts in how the client reaches whoever made the link: their
// name, email and phone while they are on the team, else their name only.
func (s *Service) recruiter(ctx context.Context, tx pgx.Tx, userID string, out *Page) error {
	who, active, err := s.deps.Users.Contact(ctx, tx, userID)
	if err != nil {
		return err
	}
	if active {
		out.RecruiterName, out.RecruiterEmail, out.RecruiterPhone = &who.Name, &who.Email, Tidy(&who.Phone)
		return nil
	}
	names, err := s.deps.Users.UserNames(ctx, tx, []string{userID})
	if n, ok := names[userID]; ok {
		out.RecruiterName = &n
	}
	return err
}

// PublicPage returns the client's page; the first visit to an open link is
// recorded on the job's activity.
func (s *Service) PublicPage(ctx context.Context, token string) (Page, error) {
	p, agency, hash, err := s.tenant(ctx, token)
	if err != nil {
		return Page{}, err
	}
	var out Page
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.ShortlistByToken(ctx, hash)
		if err != nil {
			return err
		}
		if Status(row.ExpiresAt, row.RevokedAt, s.now()) == Open {
			first, err := q.MarkShortlistOpened(ctx, row.ID)
			if err != nil {
				return err
			}
			if first {
				if err := audit.Record(ctx, tx, audit.Entry{
					Action: "client_shortlist.opened", EntityType: "job", EntityID: row.JobID, Changes: map[string]any{"shortlistId": row.ID},
				}); err != nil {
					return err
				}
			}
		}
		out, err = s.page(ctx, tx, agency, row)
		return err
	})
	return out, err
}

// open finds an open link's candidate for the client, locked; not found
// when they are not on it (or withdrew consent).
func (s *Service) open(ctx context.Context, tx pgx.Tx, hash, itemID string) (store.ClientShortlist, store.ClientShortlistCandidate, error) {
	q := store.New(tx)
	row, err := q.LockShortlistByToken(ctx, hash)
	if err != nil {
		return row, store.ClientShortlistCandidate{}, err
	}
	if Status(row.ExpiresAt, row.RevokedAt, s.now()) != Open {
		return row, store.ClientShortlistCandidate{}, apperr.New(api.ErrorCodeSHORTLISTCLOSED, "This link no longer works: ask the recruiter for a new one.")
	}
	it, err := q.LockShortlistCandidate(ctx, store.LockShortlistCandidateParams{ID: itemID, ShortlistID: row.ID})
	if database.IsNoRows(err) {
		return row, it, apperr.NotFound("candidate")
	}
	if err != nil {
		return row, it, err
	}
	no, err := s.deps.Consent.DoNotContact(ctx, tx, it.CandidateID)
	if err == nil && no {
		err = apperr.NotFound("candidate")
	}
	return row, it, err
}

// CV returns a candidate's CV for the client, named by the label; not found
// once it was deleted or moved to the Bin. With the name hidden, the file
// goes without its own title and author: a PDF viewer shows them above the
// pages (one they could not be taken out of, the recruiter was told could
// not be checked).
func (s *Service) CV(ctx context.Context, token, itemID, client string) (CVFile, error) {
	if !s.limiter.Allow(client) {
		return CVFile{}, tooMany()
	}
	p, _, hash, err := s.tenant(ctx, token)
	if err != nil {
		return CVFile{}, err
	}
	var out CVFile
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		_, it, err := s.open(ctx, tx, hash, itemID)
		if err != nil {
			return err
		}
		if it.DocumentID == nil {
			return apperr.NotFound("CV")
		}
		out, err = s.deps.CVs.File(ctx, tx, *it.DocumentID)
		out.Name = CVFileName(it.Label, out.ContentType)
		if it.NameHidden {
			out.Data, _ = fileprops.Clear(out.ContentType, out.Data)
		}
		return err
	})
	return out, err
}

func tooMany() error {
	return apperr.New(api.ErrorCodeSHORTLISTTOOMANYTRIES, "Too many tries from your address; try again in an hour.")
}
