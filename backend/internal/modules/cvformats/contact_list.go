package cvformats

// The list of formatted CVs that showed contact details (contact_clean.go),
// for the owner and for whose CVs they are.

import (
	"cmp"
	"context"
	"encoding/json"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ContactLeak is a formatted CV that showed how to reach the candidate.
type ContactLeak struct {
	DocumentID, CandidateID, CandidateName, FileName string
	Shows                                            []string
	Status                                           api.CvContactLeakStatus
	FormatAgain                                      bool // the details are out, but no job is left in it
	Sent                                             []SentCV
	FoundAt                                          time.Time
	madeBy                                           string // whose CV it is
	now                                              string // the document it is by now
}

// ContactLeaks lists those p sees, what a person has to do first, then those
// a client may have.
func (s *Service) ContactLeaks(ctx context.Context, p authz.Principal) ([]ContactLeak, error) {
	var out []ContactLeak
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) (err error) {
		out, err = s.contactLeaks(ctx, tx, p)
		return err
	})
	return out, err
}

func (s *Service) contactLeaks(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]ContactLeak, error) {
	rows, err := store.New(tx).OpenContactLeaks(ctx)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	var docs, people []string
	for _, r := range rows {
		docs, people = append(docs, cmp.Or(val(r.CleanDocumentID), r.DocumentID)), append(people, r.CandidateID)
	}
	there, err := s.deps.Files.StillThere(ctx, tx, docs)
	if err != nil {
		return nil, err
	}
	names, err := s.deps.Candidates.Names(ctx, tx, people)
	if err != nil {
		return nil, err
	}
	found := make([]ContactLeak, len(rows))
	for i, r := range rows {
		found[i] = ContactLeak{DocumentID: r.DocumentID, CandidateID: r.CandidateID, FileName: r.FileName, Shows: r.Kinds,
			Status: api.CvContactLeakStatus(r.Status), FoundAt: r.FoundAt, madeBy: r.MadeBy, now: docs[i]}
		found[i].FormatAgain = found[i].Status == api.CvContactLeakStatusByHand && r.CleanDocumentID != nil
		if err := json.Unmarshal(r.Sent, &found[i].Sent); err != nil {
			return nil, err
		}
	}
	if err := s.sentByNow(ctx, tx, p.TenantID, found); err != nil {
		return nil, err
	}
	var out []ContactLeak
	for _, l := range found {
		var known bool
		if l.CandidateName, known = names[l.CandidateID]; !known {
			continue // the candidate is in the Bin
		}
		theirs := l.madeBy == p.UserID || slices.ContainsFunc(l.Sent, func(o SentCV) bool { return o.By == p.UserID })
		if !theirs && !p.Can(api.PermissionReportsTeamRead) {
			continue
		}
		if l.Status == api.CvContactLeakStatusByHand && !there[l.now] {
			if l.Status, l.FormatAgain = api.CvContactLeakStatusDeleted, false; len(l.Sent) == 0 {
				continue // gone, and no client has it
			}
		}
		out = append(out, l)
	}
	slices.SortStableFunc(out, func(a, b ContactLeak) int { return cmp.Compare(a.rank(), b.rank()) })
	return out, nil
}

// rank puts what needs a person first, each kind that went out before the rest.
func (l ContactLeak) rank() int {
	rank := 4
	if l.Status == api.CvContactLeakStatusByHand {
		rank = 2
	}
	if len(l.Sent) > 0 {
		rank--
	}
	return rank
}

// FinishContactLeaks marks those of ids that p sees done.
func (s *Service) FinishContactLeaks(ctx context.Context, p authz.Principal, ids []string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		seen, err := s.contactLeaks(ctx, tx, p)
		if err != nil {
			return err
		}
		var mine []string
		for _, l := range seen {
			if slices.Contains(ids, l.DocumentID) {
				mine = append(mine, l.DocumentID)
			}
		}
		rows, err := store.New(tx).FinishContactLeaks(ctx, mine)
		if err != nil {
			return err
		}
		entries := make([]audit.Entry, len(rows))
		for i, r := range rows {
			entries[i] = audit.Entry{Action: "cv.contact_done", EntityType: "candidate", EntityID: r.CandidateID, Changes: map[string]any{"documentId": r.DocumentID}}
		}
		return audit.RecordAll(ctx, tx, entries)
	})
}

// ListCvContactLeaks handles GET /v1/formatted-cvs/contact-leaks.
func (h *HTTP) ListCvContactLeaks(ctx context.Context, _ api.ListCvContactLeaksRequestObject) (api.ListCvContactLeaksResponseObject, error) {
	leaks, err := h.svc.ContactLeaks(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.ListCvContactLeaks200JSONResponse{Items: make([]api.CvContactLeak, len(leaks))}
	for i, l := range leaks {
		item := api.CvContactLeak{DocumentId: l.DocumentID, CandidateId: l.CandidateID, CandidateName: l.CandidateName, FileName: l.FileName,
			Shows: make([]api.CvContactKind, len(l.Shows)), Status: l.Status, FormatAgain: l.FormatAgain, Sent: make([]api.CvSentOut, len(l.Sent)), FoundAt: l.FoundAt}
		for j, k := range l.Shows {
			item.Shows[j] = api.CvContactKind(k)
		}
		for j, o := range l.Sent {
			item.Sent[j] = api.CvSentOut{How: api.CvSentOutHow(o.How), At: o.At, To: o.To, OpenedAt: c.OrNull(o.OpenedAt)}
		}
		out.Items[i] = item
	}
	return out, nil
}

// FinishCvContactLeaks handles POST /v1/formatted-cvs/contact-leaks/done.
func (h *HTTP) FinishCvContactLeaks(ctx context.Context, req api.FinishCvContactLeaksRequestObject) (api.FinishCvContactLeaksResponseObject, error) {
	if err := h.svc.FinishContactLeaks(ctx, authz.MustFromContext(ctx), req.Body.DocumentIds); err != nil {
		return nil, err
	}
	return api.FinishCvContactLeaks204Response{}, nil
}
