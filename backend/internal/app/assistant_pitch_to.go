package app

// Bola says whom a candidate can be pitched to (1.283.0): the companies with
// an open ad they fit well and those they were pitched to lately (leads
// module), as the user may see them, in the caller's transaction.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type assistantPitchTo struct{ m *Modules }

// pitchOff is why someone is pitched to nobody, in words.
var pitchOff = map[api.LeadPitchState]string{
	api.LeadPitchStatePlaced:     "this candidate is placed, so HyPlug pitches them to nobody",
	api.LeadPitchStateNotLooking: "this candidate is marked Not looking, so HyPlug pitches them to nobody until that is changed on their page",
}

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
	pt.Off, pt.Reading, pt.Unread = pitchOff[open.Off], open.Reading, open.Unread
	for _, h := range open.Hiring {
		pt.Hiring = append(pt.Hiring, assistant.HiringNow{LeadID: h.LeadID, Title: h.Title, Company: h.CompanyName, Place: h.Place, Ad: h.Ad, Client: h.Client, PostedDays: h.PostedDays})
	}
	for _, d := range open.Pitched {
		pt.Pitched = append(pt.Pitched, assistant.PitchedThen{Title: d.Title, Company: d.CompanyName, At: d.At})
	}
	return pt, nil
}
