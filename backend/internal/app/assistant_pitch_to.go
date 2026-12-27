package app

// Bola says whom a candidate can be pitched to (1.280.0): the companies with
// an open ad they fit well and those they were pitched to lately (leads
// module), as the user may see them, in the caller's transaction.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type assistantPitchTo struct{ m *Modules }

func (a assistantPitchTo) PitchTo(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string) (assistant.PitchTo, error) {
	pt := assistant.PitchTo{CandidateID: candidateID}
	if !a.m.Leads.MayPitch(p) {
		pt.Off = "the recruiter's role may not write to companies from Leads"
		return pt, nil
	}
	open, ok, err := a.m.Leads.HiringFor(ctx, tx, p, candidateID)
	if err != nil {
		return pt, err
	}
	if !ok {
		pt.Off = "this candidate cannot be pitched to anyone (their consent was withdrawn)"
		return pt, nil
	}
	pt.Reading, pt.Unread = open.Reading, open.Unread
	for _, h := range open.Hiring {
		pt.Hiring = append(pt.Hiring, assistant.HiringNow{LeadID: h.LeadID, Title: h.Title, Company: h.CompanyName, Place: h.Place, Ad: h.Ad, Client: h.Client, PostedDays: h.PostedDays})
	}
	for _, d := range open.Pitched {
		pt.Pitched = append(pt.Pitched, assistant.PitchedThen{Title: d.Title, Company: d.CompanyName, At: d.At})
	}
	return pt, nil
}
